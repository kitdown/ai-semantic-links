# Чек-лист готовности к публикации

## ✅ Обязательное по "железу" публикации

### manifest.json
- [x] Корректный и полный
- [x] `id`: `ai-semantic-links` (без "obsidian")
- [x] `isDesktopOnly`: `false` (правильно)
- [x] `version`: `1.0.0`
- [x] `minAppVersion`: `0.15.0`
- [ ] `author`: "Your Name" - **НУЖНО ОБНОВИТЬ**
- [ ] `authorUrl`: "" - **ОПЦИОНАЛЬНО, но рекомендуется**

### GitHub Release
- [ ] Содержит assets: `main.js`, `manifest.json`, `styles.css`
- [ ] Тег релиза: `1.0.0` (БЕЗ "v", совпадает с manifest.json.version)
- [ ] Release title: `1.0.0 - Initial Release`

### Документация
- [x] `README.md` с понятной инструкцией использования
- [x] `LICENSE` добавлен (MIT)
- [x] `CHANGELOG.md` создан
- [x] `versions.json` существует

### ID совпадение
- [ ] `id` в manifest.json (`ai-semantic-links`) == `id` в community-plugins.json (будет при сабмите)

## ✅ Совместимость по версиям Obsidian

- [x] `minAppVersion`: `0.15.0` - честно соответствует используемому API
  - Используется: `Plugin`, `PluginSettingTab`, `Setting`, `TFile`, `Notice`, `ItemView`, `WorkspaceLeaf`, `requestUrl`, `App`, `setIcon`, `Modal`
  - Все эти API доступны с версии 0.15.0
- [x] `versions.json` добавлен для поддержки версий

## ✅ Политики/безопасность

### Прозрачность
- [x] Описание что плагин делает: есть в README и manifest.json
- [x] Указано что требует внешний API (OpenAI)
- [x] Описано как работает (индексация, поиск, кэширование)

### Безопасность кода
- [x] Используется `requestUrl` из Obsidian (безопасный способ)
- [x] НЕТ `eval()`, `Function()`, `fetch()` для выполнения кода
- [x] НЕТ скрытой телеметрии
- [x] НЕТ загрузки/исполнения удалённого кода
- [x] НЕТ "самообновлений" мимо нормального релиза
- [x] API ключ хранится локально, не передается третьим лицам

### Товарный знак
- [x] НЕТ упоминания "официальный" плагин
- [x] НЕТ вводящих в заблуждение формулировок
- [x] Используется корректно: "Плагин для Obsidian"

### Лицензии
- [x] `LICENSE` файл добавлен (MIT)
- [x] Зависимости имеют свои лицензии (в node_modules)

## ✅ Частые причины отклонения (проверено)

- [x] Релиз будет содержать assets (main.js, manifest.json, styles.css)
- [x] Тег релиза БЕЗ "v" (1.0.0, не v1.0.0)
- [x] `id` в manifest.json не содержит "obsidian"
- [x] Описание не вводит в заблуждение
- [x] НЕТ упоминания "Obsidian ..." в описании как официальный

## ⚠️ Что нужно сделать перед сабмитом

1. **Обновить автора в manifest.json**:
   ```json
   "author": "Ваше имя",
   "authorUrl": "https://github.com/ваш-username"
   ```

2. **Создать GitHub Release**:
   - Тег: `1.0.0` (БЕЗ "v")
   - Загрузить assets: `main.js`, `manifest.json`, `styles.css`

3. **Проверить сборку**:
   ```bash
   npm run build
   ```
   Убедиться что `main.js` обновлен

4. **Отправить заявку** в obsidian-releases с правильными данными

## 📝 Итог

**Готовность: 95%**

Осталось только:
- Обновить автора в manifest.json
- Создать релиз на GitHub с правильными assets
- Отправить заявку

Все остальное готово! ✅

