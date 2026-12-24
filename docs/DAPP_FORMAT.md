# Формат пакета `.dapp`

Статус: шаг 1 вехи 1.1. Модуль `src/dapps/` читает и валидирует пакеты как
данные; он не устанавливает, не запускает и не выдаёт разрешения приложению.
Реестр, права, песочница и UI — следующие шаги 1.1.

## Manifest

Manifest — JSON-объект с обязательными полями:

| Поле | Тип | Правило |
| --- | --- | --- |
| `id` | string | `^[a-z0-9][a-z0-9._-]*$`, не длиннее 64 символов, как id приложений SDK |
| `version` | string | строгий SemVer 2.0.0 (`1.2.0`, `1.2.0-beta.1+build.7`), без `v`, не длиннее 64 символов |
| `icon` | string | короткий текст/эмодзи, 1–64 символа; URL/data-схемы и управляющие символы запрещены |
| `permissions` | string[] | только whitelist, без повторов; массив может быть пустым |
| `entry` | string | безопасный относительный POSIX-путь к файлу внутри пакета |
| `title` | string | необязательное имя для UI, 1–80 символов |

Неизвестные поля manifest отклоняются. Строки `id`, `version`, `permissions`
и `entry` не нормализуются (пробелы и другой регистр — ошибка). `permissions`
— это **запрос** приложения, а не выданное право: парсер ничего не разрешает.
Whitelist: `vfs.read`, `vfs.write`, `dialogs`, `storage`, `clipboard`,
`notifications`, `network`. Сеть не включается одним наличием `network` в
manifest: она должна быть явно разрешена пользователем на шаге модели прав.

### Безопасный путь

Путь `entry` и все пути файлов:

- относительные, через `/`, без ведущего и завершающего `/` и без `\`;
- без drive-letter, `:`, URL-схем, `.`/`..`, пустых сегментов и NUL;
- каждый сегмент: `[A-Za-z0-9][A-Za-z0-9._-]*`, не длиннее 64 символов и не
  заканчивается точкой; максимум 8 сегментов;
- весь путь — не длиннее 128 символов.

Это исключает `../`, абсолютные пути, `C:\...`, обратные слэши и
percent-кодированный обход. Пути чувствительны к регистру.

## JSON-контейнер

Расширение `.dapp` не определяет формат: JSON и ZIP различаются по содержимому.
Для JSON подходит UTF-8 (BOM допускается):

```json
{
  "schema": "deskweb.dapp",
  "version": 1,
  "manifest": {
    "id": "notes-plus",
    "title": "Notes Plus",
    "version": "1.2.0",
    "icon": "📝",
    "permissions": ["storage", "vfs.read"],
    "entry": "app/index.html"
  },
  "files": {
    "app/index.html": "<!doctype html><title>Notes</title>",
    "assets/logo.png": {
      "encoding": "base64",
      "content": "iVBORw0KGgo="
    }
  }
}
```

`schema` должен быть `"deskweb.dapp"`, `version` контейнера — `1` (это не
версия приложения). `files` — объект «путь → содержимое»: строка означает
UTF-8 текст, объект `{ "encoding": "base64", "content": "..." }` — двоичные
данные. `manifest.json` зарезервирован и не может быть payload-файлом.
Содержимое `entry` должно существовать в `files`.

## ZIP-контейнер

В корне архива лежит `manifest.json`, а `entry` указывает на другой файл
архива; `manifest.json` в результат как payload не попадает. Поддерживаются
обычные файлы, сжатые методами `0` (stored) и `8` (raw deflate), UTF-8 имена,
стандартный central directory. Каталоги проверяются и пропускаются.

Без внешних зависимостей чтение реализовано в `src/dapps/zip.ts`. Отклоняются:
шифрование, ZIP64, multi-disk, симлинки и другие специальные типы, неизвестное
сжатие, дубликаты имён, небезопасные пути, несовпадение локального и
центрального заголовков, несоответствие размера, превышение лимитов и
несовпадение CRC-32.

## Лимиты

| Лимит | Значение |
| --- | ---: |
| размер входного пакета (JSON-текст или ZIP) | 2 МиБ |
| JSON manifest (компактно) / `manifest.json` в ZIP | 64 КиБ |
| payload-файлов (без manifest и каталогов) | 128 |
| размер одного распакованного файла | 1 МиБ |
| суммарный распакованный объём | 4 МиБ |
| длина пути / глубина | 128 символов / 8 сегментов |
| записей `permissions` | 16 (фактически не более 7 уникальных из whitelist) |

Лимиты объявлены в `DAPP_LIMITS` (`src/dapps/manifest.ts`) и проверяются до
распаковки. Для deflate дополнительно контролируется фактический объём
потока, поэтому запись не может развернуться больше заявленного в заголовке.
CRC-32 проверяется после распаковки.

## API и ошибки

```ts
import {
  DappPackageError,
  parseDappManifest,
  parseDappPackage,
} from "../src/dapps";

const manifest = parseDappManifest(untrustedObject);
const pkg = await parseDappPackage(untrustedBytesOrJson);
// pkg.format: "json" | "zip"
// pkg.manifest: DappManifest
// pkg.files: ReadonlyMap<string, Uint8Array>, manifest.json исключён
```

`parseDappPackage` принимает JSON-строку, `ArrayBuffer` или `Uint8Array`
(учитывается `byteOffset`/`byteLength` представления) и всегда возвращает
Promise. `parseDappManifest` синхронный и возвращает защитную копию manifest.
При ошибке бросается `DappPackageError` с `code` из `DappPackageErrorCode`
(`invalid-id`, `invalid-version`, `invalid-entry`, `limit-exceeded`,
`invalid-archive`, `checksum-mismatch`, `missing-entry` и др.). Сообщения
предназначены для пользователя, но не должны подменять локализованный UI.

Модуль не использует `eval`, не исполняет строки пакета и не пишет архивы на
диск. Unit-тесты — `tests/dapp-package.test.ts`.
