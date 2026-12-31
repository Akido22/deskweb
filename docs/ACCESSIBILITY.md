# Доступность DeskWeb 1.2

Аудит доступности выполнен в рамках вехи 1.0. Проверка автоматизирована:
`pnpm verify:a11y` (скрипт `scripts/verify-a11y.mjs`) — это одновременно
keyboard-only E2E-сценарий и axe-аудит ключевых экранов. Команда входит в CI
рядом с `verify:acceptance`.

**Актуализация 1.1.0 (2026-12-24).** `pnpm verify:a11y` снова зелёный:
32 проверки, 7 экранов, 0 нарушений critical/serious. В раздел Settings
Applications входят нативные кнопки, подписанные чекбоксы и `fieldset/legend`
для разрешений; экран Settings проверяется axe-аудитом целиком.

**Актуализация 1.2.0 (2026-12-26).** `pnpm verify:a11y` — 32 проверки,
7 экранов, 0 нарушений axe (critical/serious). Новые элементы File Manager
(Host folder, Export ZIP/Import archive, History, progress/Cancel) используют
нативные button/select/input, `role="dialog"`, `role="status"` и закрываются
клавишей `Escape`; отдельный a11y-сценарий для них не раздувался.

**Актуализация 1.3.0 (2026-12-30).** `pnpm verify:a11y` — 32 проверки,
7 экранов, 0 нарушений axe (critical/serious). Новые элементы Workspace UX
используют нативные контролы и подписи: чекбоксы `sounds`/`reducedMotion`
и `compactTaskbar`, color-input и кнопка «Use global» для обоев столов,
кнопка snooze в action-toast (`button` внутри `role="status"`),
нативные контролы `<video>`; theme/sound/desktop labels переведены EN/RU.
На узком/touch-вьюпорте увеличены кнопки заголовка, hit-area resize-ручки
(36×36), пункты меню и taskbar-кнопки с сохранёнными `aria-label`/`title`.
`prefers-reduced-motion` и настройка `reducedMotion` отключают анимации;
`verify:a11y` по-прежнему проверяет исходные 32 пункта без раздувания.

**Актуализация 1.4.0 (шаг 2, 2026-12-30).** Системное меню окна и строка меню
`win311` используют `role="menu"`/`role="menuitem"`, `aria-expanded`,
`aria-haspopup`, `aria-label`, навигацию стрелками/Home/End/Enter/Space и
Escape с возвратом фокуса на триггер; у title-bar кнопки, пунктов меню и
строки меню есть видимый focus-ring (смещён внутрь, чтобы не обрезался
`overflow: hidden` title bar), у Size box сохранены увеличенные touch-зоны.
Полный `pnpm verify:a11y` по плану вехи запускается в шаге 7; новых axe-экранов
на шаге 2 не добавлялось.

**Актуализация 1.4.0 (шаг 6, 2026-12-31).** `pnpm verify:a11y` — 32 проверки,
7 экранов, 0 axe-нарушений. Общий `ContextMenu` фокусирует первый доступный
пункт, поддерживает стрелки/Home/End/Enter/Space/Tab/Escape, возвращает фокус
после Escape и действия и имеет локализованное `aria-label`. Диалог ярлыка
удерживает Tab/Shift+Tab внутри `role="dialog"`/`aria-modal="true"`,
закрывается по Escape с возвратом фокуса и обновляет подписи на лету;
Program Manager использует ARIA-группы, `aria-expanded`, клавиатурный
запуск/восстановление и сохраняет фокус при перерисовке. Settings содержит
раздел Windows 3.11 с переключателем Program Manager; новые EN/RU-строки
проходят parity-тест. Новых анимаций нет; общий `motion.css` отключает
animation/transition при reduced-motion. Схема настроек осталась v3, старые
записи получают `programManager: false` без отдельной миграции.

**Релиз 1.4.0 (2026-12-31).** Финальный прогон `pnpm verify:a11y` — 32
проверки, 7 экранов, 0 нарушений axe (critical/serious), без ошибок
консоли/страницы. Существующий набор a11y-проверок не раздувался; новые
клавиатурные сценарии меню, ярлыков и Program Manager покрыты unit-тестами и
общим acceptance-сценарием 1.4.

**Релиз 1.5.0 (2026-12-31).** Финальный прогон `pnpm verify:a11y` — 32
проверки, 7 экранов, 0 нарушений axe (critical/serious), без ошибок
консоли/страницы. Новый интерфейс 1.5 — только текстовый вывод Terminal 2.0
(`help`/`which`/утилиты/`.bat`) и чекбокс Settings «Allow terminal network
access» с EN/RU-подписью и пояснением; набор a11y-проверок не раздувался,
новые команды покрыты unit-тестами и acceptance-сценарием 1.5.

## Инструменты

- **axe-core 4.14.1** (dev-зависимость, только для проверок; в production-бандл
  не попадает). Теги правил: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`,
  `wcag22aa`, `best-practice`.
- Playwright (`playwright-core`) с системным Chromium/Chrome/Edge; движок
  выбирается в `scripts/browser-utils.mjs` (см. `docs/CROSS_BROWSER.md`).
- Проверка считается зелёной, если нет нарушений уровня **critical** или
  **serious**; отчёт печатает все найденные правила. На момент релиза 1.0
  аудит даёт **0 нарушений** на всех 7 экранах.

## Keyboard-only сценарий

Сценарий не использует мышь и клики (только клавиатура и программная проверка
состояния DOM):

1. BIOS/POST: любая клавиша пропускает POST, `Enter` продолжает загрузку;
   фокус оказывается в полноэкранном shell.
2. Shell: `ver` + `Enter` выполняет команду; `win` + `Enter` переключает в GUI,
   фокус переносится в GUI (taskbar Start), поэтому `F1` работает.
3. `F1` открывает Start menu с фокусом внутри; `aria-expanded` у кнопки Start
   равен `true`. Печать фильтрует список, `Enter` запускает приложение.
4. **Notepad**: фокус в редакторе; `Ctrl+O` открывает файловый диалог,
   `Tab`/`Shift+Tab` не выходят за пределы диалога (focus trap), `Escape`
   закрывает его и возвращает фокус в Notepad. `Tab` доходит до вкладок,
   `ArrowLeft`/`ArrowRight` переключают вкладки, `Delete` закрывает вкладку в
   фокусе.
5. **Paint**: фокус на canvas; `Tab` доходит до списка слоёв (listbox),
   `ArrowUp`/`ArrowDown` переключают слой, `V` меняет его видимость.
6. **Settings**: открывается из Start menu; `Tab` входит в окно и доходит до
   интерактивных элементов.
7. `Escape` закрывает Start menu. У всех проверенных элементов с клавиатурным
   фокусом есть видимый focus ring (`:focus-visible`, outline не `none`).

## Экраны axe-аудита

| Экран | Селектор | Результат |
| --- | --- | --- |
| Полноэкранный shell | `#shell-host` | 0 нарушений |
| Рабочий стол + Start menu + taskbar | `#wm` | 0 нарушений |
| Notepad | `.app-notepad` | 0 нарушений |
| Файловый диалог Notepad | `.notepad-dialog-overlay` | 0 нарушений |
| Paint | `.app-paint` | 0 нарушений |
| Панель слоёв Paint | `.paint-layers` | 0 нарушений |
| Settings | `.app-settings` | 0 нарушений |

## Что исправлено в ходе аудита

- **Start menu** (`src/wm/startmenu.ts`): обычный контейнер был `role="menu"`,
  но содержал поле поиска, статус и подвал — критическое нарушение
  `aria-required-children`. Теперь popup — это `role="dialog"` с подписью, а
  список команд внутри — отдельный `role="menu"` (`start-menu-list`) с
  `menuitem`-пунктами. Классы, id, data-атрибуты и навигация сохранены.
- **Фокус при переключении в GUI** (`src/main.ts`, `src/wm/wm.ts`,
  `src/wm/window.ts`): раньше скрытый input shell сохранял DOM-фокус, и
  GUI-шорткаты (`F1` и др.) не работали. Теперь при показе GUI фокус уходит в
  активное окно (оно получило `tabindex="-1"`) или на кнопку Start, а
  активация окна переносит фокус в него, если приложение само не сфокусировало
  контрол. Фокус из модального диалога не перехватывается.
- **Notepad, вкладки** (`src/apps/notepad.ts`, `src/apps/apps.css`):
  `role="tab"` перенесён на внутренний `.notepad-tab-button`, кнопка закрытия
  стала соседом вкладки, а не её потомком (иначе `nested-interactive`).
  Кнопка закрытия остаётся кликабельной мышью, но скрыта от AT
  (`aria-hidden`, `tabindex="-1"`) и не ломает `tablist`; клавиатурное
  закрытие — `Delete` (объявлено через `aria-keyshortcuts`). Высота вкладок
  увеличена до 24 px (`target-size` WCAG 2.2).
- **Paint, слои** (`src/apps/paint.ts`, `src/apps/apps.css`): `role="option"`
  теперь только у текстовой части `.paint-layer-option`, кнопка видимости —
  сосед и скрыта от AT; `V` переключает видимость, фокус сохраняется на слое.
  Список слоёв — `div[role="listbox"]` (не `ul`, потому что `li` внутри
  `listbox` запрещён). Образцы палитры увеличены до 24×24 px
  (`target-size`).
- **ARIA-роли и подписи**: окна — `role="dialog"` + `aria-label` (не modal),
  кнопки окна имеют `aria-label`, taskbar-группы — `role="group"` с
  подписями, кнопки Start/desktop/window — `aria-expanded`/`aria-pressed`,
  вкладки Notepad и слои Paint — `tablist`/`tab`/`listbox`/`option` с
  `aria-selected`; диалоги хоста — `role="dialog"`, `aria-modal="true"`,
  `aria-labelledby`, focus trap и возврат фокуса. Подписи слоёв теперь
  включают имя, прозрачность и видимость.
- Новые i18n-ключи (EN/RU): `start.items.aria`, `paint.layerAria`,
  `paint.layerVisibleState`, `paint.layerHiddenState`.

## Автотесты

- `tests/wm.test.ts`: структура Start menu (`dialog` + `menu`), фокус в окне
  при активации и сохранение фокуса на контроле внутри окна.
- `tests/apps.test.ts`: вкладки Notepad (`role="tab"` без вложенных кнопок,
  `Delete` закрывает вкладку), слои Paint (текстовый `option`, `V` меняет
  видимость).
- `tests/sdk.test.ts`/`tests/sdk-contract.test.ts`: публичный SDK не затронут.

## Ограничения

- Автоматический axe-аудит не заменяет ручную проверку скринридером
  (NVDA/VoiceOver); ручной прогон не выполнялся.
- Аудит покрывает ключевые экраны из таблицы, а не каждое приложение и
  состояние (например, все вкладки Settings или контекстные меню).
- `aria-hidden` на кнопках закрытия вкладки/видимости слоя — осознанный
  компромисс ради валидной ARIA-структуры `tablist`/`listbox`; клавиатурные
  альтернативы (`Delete`, `V`) покрыты тестами и объявлены через
  `aria-keyshortcuts`.
- Кроссбраузерная матрица и ручная проверка Edge/Safari описаны в
  `docs/CROSS_BROWSER.md` (шаг 6 вехи).
