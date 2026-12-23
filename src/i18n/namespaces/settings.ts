import type { TranslationNamespace } from "../types";

export const settingsNamespace: TranslationNamespace = {
  en: {
    "app.settings.title": "Settings",
    "settings.title": "Settings",
    "settings.subtitle":
      "Changes apply immediately and are stored in this browser (localStorage).",
    "settings.section.appearance": "Appearance",
    "settings.section.system": "System",
    "settings.section.profiles": "Profiles",
    "settings.section.desktops": "Desktops",
    "settings.section.data": "Data",
    "settings.section.shortcuts": "Shortcuts",
    "settings.theme": "Theme",
    "settings.wallpaper": "Wallpaper",
    "settings.custom": "Custom",
    "settings.customWallpaper.aria": "Custom wallpaper color",
    "settings.customAccent.aria": "Custom accent color",
    "settings.accentColor": "Accent color",
    "settings.accentHelp":
      "The accent colors active titlebars, selections, menus and focus outlines. Wallpaper uses flat colors only.",
    "settings.status.theme": "Theme: {theme}.",
    "settings.status.wallpaper": "Wallpaper: {label}.",
    "settings.status.wallpaperSaved": "Wallpaper colour saved.",
    "settings.status.accent": "Accent: {label}.",
    "settings.status.accentSaved": "Accent colour saved.",
    "settings.startMode": "Start mode",
    "settings.startMode.aria": "Start mode",
    "settings.startMode.dos": "DOS shell (default)",
    "settings.startMode.gui": "GUI desktop",
    "settings.status.startMode": "Start mode: {mode}. Used on the next start.",
    "settings.currentDateTime": "Current date and time",
    "settings.currentDateTime.aria": "Current date and time",
    "settings.clock24": "Use a 24-hour clock in the taskbar",
    "settings.status.clock24": "Taskbar clock: 24-hour format.",
    "settings.status.clock12": "Taskbar clock: 12-hour format.",
    "settings.restoreSession": "Restore open windows after reload",
    "settings.restoreSession.help":
      "When enabled, open windows and their files are restored after a reload or profile switch. Turn it off to start with an empty desktop.",
    "settings.status.restoreSessionOn": "Session restore: enabled.",
    "settings.status.restoreSessionOff": "Session restore: disabled.",
    "settings.installApp": "Install app",
    "settings.install": "Install DeskWeb",
    "settings.installed": "Installed",
    "settings.installHelp":
      "Install DeskWeb as a standalone app. You can launch it from your Start menu or home screen.",
    "settings.installHelpInstalled":
      "DeskWeb is installed and running as an app.",
    "settings.installHelpUnavailable":
      "Installation is not available in this browser. Use the browser menu to install DeskWeb or add it to your home screen.",
    "settings.installRequested": "Install prompt requested.",
    "settings.installAccepted":
      "Installation accepted. DeskWeb may now open as an app.",
    "settings.installDismissed":
      "Installation dismissed. You can try again from this page.",
    "settings.installDismissedNext":
      "Installation dismissed. You can try again on your next visit.",
    "settings.installUnavailable":
      "Installation is not available in this browser.",
    "settings.systemHelp":
      "The date and time come from this computer. The start mode is saved and used automatically on the next start: GUI opens the desktop after boot, DOS shows the shell as usual.",
    "settings.language": "Language",
    "settings.language.aria": "Interface language",
    "settings.language.help":
      "The interface language changes immediately. Your choice is saved in this browser.",
    "settings.language.status": "Language: {language}.",
    "settings.profile.current": "Current profile",
    "settings.profile.create": "Create profile",
    "settings.profile.namePlaceholder": "New profile name",
    "settings.profile.rename": "Rename",
    "settings.profile.renameAria": "Profile name",
    "settings.profile.delete": "Delete profile",
    "settings.profile.deleteConfirm":
      "Delete the current profile and its files? This cannot be undone.",
    "settings.profile.help":
      "Every profile has its own files, settings, window layout, shell state and pinned apps. Existing data belongs to the Default profile. Switching reloads the desktop.",
    "settings.profile.switching": "Switching profile...",
    "settings.profile.created": "Profile created: {name}.",
    "settings.profile.renamed": "Profile renamed.",
    "settings.profile.renameFailed": "Could not rename the profile.",
    "settings.profile.deleted": "Profile deleted.",
    "settings.data": "Data",
    "settings.resetVfs": "Reset VFS...",
    "settings.resetVfs.confirm":
      "Delete all files and restore the factory seed (C:\\DESKWEB and AUTOEXEC.BAT)? Shell history and settings are kept. The desktop reloads after the reset.",
    "settings.resetVfs.yes": "Reset VFS",
    "settings.resetVfs.restoring": "Restoring the factory filesystem...",
    "settings.resetVfs.failed": "VFS reset failed: {error}",
    "settings.resetVfs.restored":
      "Filesystem restored to the factory seed. Reloading...",
    "settings.filesystem": "Filesystem",
    "settings.resetVfs.help":
      "VFS reset restores the original seed files. It does not clear shell history, notepad recent files or appearance settings.",
    "settings.backup.download": "Download VFS backup",
    "settings.backup.restore": "Restore VFS from backup...",
    "settings.backup.confirm":
      "Restore the filesystem from a backup file? All current files and folders will be replaced.",
    "settings.backup.confirmYes": "Restore VFS",
    "settings.backup.preparing": "Preparing VFS backup...",
    "settings.backup.downloaded": "VFS backup downloaded as {filename}.",
    "settings.backup.failed": "VFS backup failed: {error}",
    "settings.backup.choose":
      "Restore VFS from {filename}? All current files and folders will be replaced by the backup. The desktop reloads afterwards.",
    "settings.backup.loaded":
      "Backup file {filename} loaded. Confirm the restore.",
    "settings.backup.readFailed": "Could not read backup file: {error}",
    "settings.backup.cancelled": "VFS restore cancelled.",
    "settings.backup.none": "No backup file selected.",
    "settings.backup.restoring": "Restoring VFS from backup...",
    "settings.backup.restoreFailed": "VFS restore failed: {error}",
    "settings.backup.restored": "Filesystem restored from backup. Reloading...",
    "settings.backup.label": "VFS backup",
    "settings.backup.help":
      "Download saves the current files as {filename}. Restore replaces all current files and folders with the chosen backup; the desktop reloads afterwards. Both actions are local and never use the network.",
    "settings.layout.reset": "Reset window layout...",
    "settings.layout.confirm":
      "Forget saved window positions and window mode, then reload the desktop? Files, shell history and appearance are kept.",
    "settings.layout.yes": "Reset layout",
    "settings.layout.cleared": "Window layout cleared. Reloading...",
    "settings.layout.label": "Window layout",
    "settings.layout.help":
      "Window layout reset forgets open windows, their positions and the floating/tiled mode. It does not affect files or settings.",
    "settings.shortcutsHelp":
      "Some system shortcuts (Alt+Tab, Alt+F4, the Meta key) can be captured by the operating system or browser before DeskWeb sees them. The browser-safe duplicates work everywhere.",
    "settings.confirm.cancel": "Cancel",
    "settings.theme.beige": "Beige",
    "settings.theme.classic": "Classic Gray",
    "settings.wallpaper.theme": "Theme",
    "settings.wallpaper.beige": "Beige",
    "settings.wallpaper.gray": "Gray",
    "settings.wallpaper.teal": "Teal",
    "settings.wallpaper.navy": "Navy",
    "settings.wallpaper.black": "Black",
    "settings.accent.blue": "Blue",
    "settings.accent.teal": "Teal",
    "settings.accent.green": "Green",
    "settings.accent.red": "Red",
    "settings.accent.magenta": "Magenta",
  },
  ru: {
    "app.settings.title": "Настройки",
    "settings.title": "Настройки",
    "settings.subtitle":
      "Изменения применяются сразу и сохраняются в этом браузере (localStorage).",
    "settings.section.appearance": "Оформление",
    "settings.section.system": "Система",
    "settings.section.profiles": "Профили",
    "settings.section.desktops": "Рабочие столы",
    "settings.section.data": "Данные",
    "settings.section.shortcuts": "Горячие клавиши",
    "settings.theme": "Тема",
    "settings.wallpaper": "Обои",
    "settings.custom": "Свой цвет",
    "settings.customWallpaper.aria": "Свой цвет обоев",
    "settings.customAccent.aria": "Свой цвет акцента",
    "settings.accentColor": "Цвет акцента",
    "settings.accentHelp":
      "Цвет акцента окрашивает активные заголовки окон, выделения, меню и рамки фокуса. Обои используют только сплошные цвета.",
    "settings.status.theme": "Тема: {theme}.",
    "settings.status.wallpaper": "Обои: {label}.",
    "settings.status.wallpaperSaved": "Цвет обоев сохранён.",
    "settings.status.accent": "Акцент: {label}.",
    "settings.status.accentSaved": "Цвет акцента сохранён.",
    "settings.startMode": "Режим запуска",
    "settings.startMode.aria": "Режим запуска",
    "settings.startMode.dos": "Оболочка DOS (по умолчанию)",
    "settings.startMode.gui": "Графический рабочий стол",
    "settings.status.startMode":
      "Режим запуска: {mode}. Применится при следующем запуске.",
    "settings.currentDateTime": "Текущие дата и время",
    "settings.currentDateTime.aria": "Текущие дата и время",
    "settings.clock24": "24-часовой формат часов на панели задач",
    "settings.status.clock24": "Часы на панели задач: 24-часовой формат.",
    "settings.status.clock12": "Часы на панели задач: 12-часовой формат.",
    "settings.restoreSession": "Восстанавливать окна после перезагрузки",
    "settings.restoreSession.help":
      "Если включено, открытые окна и их файлы восстанавливаются после перезагрузки или смены профиля. Отключите, чтобы начинать с пустого рабочего стола.",
    "settings.status.restoreSessionOn": "Восстановление сессии: включено.",
    "settings.status.restoreSessionOff": "Восстановление сессии: выключено.",
    "settings.installApp": "Установка приложения",
    "settings.install": "Установить DeskWeb",
    "settings.installed": "Установлено",
    "settings.installHelp":
      "Установите DeskWeb как отдельное приложение. Его можно запускать из меню «Пуск» или с домашнего экрана.",
    "settings.installHelpInstalled":
      "DeskWeb установлен и работает как приложение.",
    "settings.installHelpUnavailable":
      "Установка недоступна в этом браузере. Воспользуйтесь меню браузера, чтобы установить DeskWeb или добавить его на домашний экран.",
    "settings.installRequested": "Запрошено приглашение к установке.",
    "settings.installAccepted":
      "Установка подтверждена. Теперь DeskWeb может открываться как приложение.",
    "settings.installDismissed":
      "Установка отклонена. Попробуйте снова на этой странице.",
    "settings.installDismissedNext":
      "Установка отклонена. Попробуйте снова при следующем посещении.",
    "settings.installUnavailable": "Установка недоступна в этом браузере.",
    "settings.systemHelp":
      "Дата и время берутся с этого компьютера. Режим запуска сохраняется и применяется при следующем старте: GUI открывает рабочий стол после загрузки, DOS показывает оболочку как обычно.",
    "settings.language": "Язык",
    "settings.language.aria": "Язык интерфейса",
    "settings.language.help":
      "Язык интерфейса меняется сразу. Выбор сохраняется в этом браузере.",
    "settings.language.status": "Язык: {language}.",
    "settings.profile.current": "Текущий профиль",
    "settings.profile.create": "Создать профиль",
    "settings.profile.namePlaceholder": "Имя нового профиля",
    "settings.profile.rename": "Переименовать",
    "settings.profile.renameAria": "Имя профиля",
    "settings.profile.delete": "Удалить профиль",
    "settings.profile.deleteConfirm":
      "Удалить текущий профиль и его файлы? Это действие нельзя отменить.",
    "settings.profile.help":
      "У каждого профиля свои файлы, настройки, раскладка окон, состояние оболочки и закреплённые приложения. Существующие данные становятся профилем по умолчанию. Переключение перезагружает рабочий стол.",
    "settings.profile.switching": "Переключение профиля...",
    "settings.profile.created": "Профиль создан: {name}.",
    "settings.profile.renamed": "Профиль переименован.",
    "settings.profile.renameFailed": "Не удалось переименовать профиль.",
    "settings.profile.deleted": "Профиль удалён.",
    "settings.data": "Данные",
    "settings.resetVfs": "Сбросить VFS...",
    "settings.resetVfs.confirm":
      "Удалить все файлы и восстановить заводской набор (C:\\DESKWEB и AUTOEXEC.BAT)? История оболочки и настройки сохранятся. После сброса рабочий стол перезагрузится.",
    "settings.resetVfs.yes": "Сбросить VFS",
    "settings.resetVfs.restoring":
      "Восстановление заводской файловой системы...",
    "settings.resetVfs.failed": "Не удалось сбросить VFS: {error}",
    "settings.resetVfs.restored":
      "Файловая система восстановлена до заводского набора. Перезагрузка...",
    "settings.filesystem": "Файловая система",
    "settings.resetVfs.help":
      "Сброс VFS восстанавливает исходные файлы. Он не очищает историю оболочки, недавние файлы Блокнота и настройки оформления.",
    "settings.backup.download": "Скачать резервную копию VFS",
    "settings.backup.restore": "Восстановить VFS из копии...",
    "settings.backup.confirm":
      "Восстановить файловую систему из резервной копии? Все текущие файлы и папки будут заменены.",
    "settings.backup.confirmYes": "Восстановить VFS",
    "settings.backup.preparing": "Подготовка резервной копии VFS...",
    "settings.backup.downloaded": "Резервная копия VFS скачана как {filename}.",
    "settings.backup.failed": "Не удалось создать копию VFS: {error}",
    "settings.backup.choose":
      "Восстановить VFS из {filename}? Все текущие файлы и папки будут заменены копией. После этого рабочий стол перезагрузится.",
    "settings.backup.loaded":
      "Файл копии {filename} загружен. Подтвердите восстановление.",
    "settings.backup.readFailed": "Не удалось прочитать файл копии: {error}",
    "settings.backup.cancelled": "Восстановление VFS отменено.",
    "settings.backup.none": "Файл резервной копии не выбран.",
    "settings.backup.restoring": "Восстановление VFS из копии...",
    "settings.backup.restoreFailed": "Не удалось восстановить VFS: {error}",
    "settings.backup.restored":
      "Файловая система восстановлена из копии. Перезагрузка...",
    "settings.backup.label": "Резервная копия VFS",
    "settings.backup.help":
      "Скачивание сохраняет текущие файлы как {filename}. Восстановление заменяет все текущие файлы и папки выбранной копией; после этого рабочий стол перезагружается. Оба действия выполняются локально и не используют сеть.",
    "settings.layout.reset": "Сбросить расположение окон...",
    "settings.layout.confirm":
      "Забыть сохранённые позиции окон и режим окон, затем перезагрузить рабочий стол? Файлы, история оболочки и оформление сохранятся.",
    "settings.layout.yes": "Сбросить расположение",
    "settings.layout.cleared": "Расположение окон сброшено. Перезагрузка...",
    "settings.layout.label": "Расположение окон",
    "settings.layout.help":
      "Сброс расположения окон забывает открытые окна, их позиции и режим плавающих/мозаичных окон. Файлы и настройки не затрагиваются.",
    "settings.shortcutsHelp":
      "Некоторые системные сочетания (Alt+Tab, Alt+F4, клавиша Meta) могут перехватываться операционной системой или браузером раньше, чем их увидит DeskWeb. Безопасные в браузере дубликаты работают везде.",
    "settings.confirm.cancel": "Отмена",
    "settings.theme.beige": "Бежевая",
    "settings.theme.classic": "Классический серый",
    "settings.wallpaper.theme": "Как в теме",
    "settings.wallpaper.beige": "Бежевые",
    "settings.wallpaper.gray": "Серые",
    "settings.wallpaper.teal": "Бирюзовые",
    "settings.wallpaper.navy": "Тёмно-синие",
    "settings.wallpaper.black": "Чёрные",
    "settings.accent.blue": "Синий",
    "settings.accent.teal": "Бирюзовый",
    "settings.accent.green": "Зелёный",
    "settings.accent.red": "Красный",
    "settings.accent.magenta": "Пурпурный",
  },
};
