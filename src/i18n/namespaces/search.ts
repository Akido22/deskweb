import type { TranslationNamespace } from "../types";

export const searchNamespace: TranslationNamespace = {
  en: {
    "app.search.title": "Search",
    "search.placeholder": "Search files, commands and apps",
    "search.inputAria": "Search files, shell commands and applications",
    "search.resultsAria": "Search results",
    "search.hint": "Type to search VFS files, shell commands and applications.",
    "search.empty": "No matches.",
    "search.searching": "Searching...",
    "search.status": "{count} result(s) for “{query}”.",
    "search.kind.app": "Application",
    "search.kind.command": "Shell command",
    "search.kind.file": "File",
    "search.kind.folder": "Folder",
    "search.activated.app": "Opening {name}...",
    "search.activated.command": "Inserted {name} into Terminal.",
    "search.activated.file": "Opening {name}...",
  },
  ru: {
    "app.search.title": "Поиск",
    "search.placeholder": "Поиск файлов, команд и приложений",
    "search.inputAria": "Поиск файлов, команд оболочки и приложений",
    "search.resultsAria": "Результаты поиска",
    "search.hint":
      "Введите запрос для поиска файлов VFS, команд оболочки и приложений.",
    "search.empty": "Ничего не найдено.",
    "search.searching": "Поиск...",
    "search.status": "Найдено результатов: {count} по запросу «{query}».",
    "search.kind.app": "Приложение",
    "search.kind.command": "Команда оболочки",
    "search.kind.file": "Файл",
    "search.kind.folder": "Папка",
    "search.activated.app": "Открытие: {name}...",
    "search.activated.command": "Команда {name} вставлена в терминал.",
    "search.activated.file": "Открытие: {name}...",
  },
};
