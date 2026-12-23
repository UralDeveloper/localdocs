# LocalDocs

Локальный редактор документов (аналог Google Docs): Tiptap + маленький Node-сервер.
Файлы хранятся в ~/Documents/LocalDocs (JSON). Экспорт: DOCX, Markdown, HTML, PDF. Выгрузка в Google Drive как нативный Google Doc.

## Запуск (macOS)
    brew install node      # если нет
    npm install
    npm run build
    npm start              # http://localhost:5170

Папку и порт можно сменить: DOCS_DIR=/путь PORT=5170 npm start

## Google Drive
1. console.cloud.google.com → Credentials → OAuth client ID (Web application),
   Authorized JavaScript origins: http://localhost:5170. Включить Google Drive API.
2. В приложении «⚙ Google Drive» → вставить Client ID.
3. «☁ В Google Drive» — документ создаётся/обновляется как Google Doc (доступ только drive.file).
