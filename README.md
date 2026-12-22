# LLM IT Team

Конфигурация команды AI-агентов для разработки (Dify).

## Состав команды
- **Аня (Аналитик)** — уточняет требования, пишет ТЗ и заводит/обновляет задачи в GitHub.
- **Ваня (Разработчик)** — реализует задачу по ТЗ, пишет код и описывает проверку.
- **Боря (Тестировщик / QA)** — проверяет реализацию по AC, пишет тест-кейсы и баг-репорты.

## Файлы
- `agents/analyst.md` — промпт и настройки Аналитика
- `agents/developer.md` — промпт и настройки Разработчика
- `agents/qa.md` — промпт и настройки Тестировщика
- `workflow.md` — процесс передачи задач между агентами
- `templates/github-issue.md` — шаблон issue/ТЗ для GitHub
- `scripts/pipeline.mjs` — запуск цепочки Аня → Ваня → Боря через Dify API
- `scripts/watch-github.mjs` — watcher: новый GitHub issue → запуск pipeline

## Базовые настройки (Dify)
- Провайдер: OpenCode Go (OpenAI-compatible)
- Base URL: `https://opencode.ai/zen/go/v1`
- Модель (старт): `iceman-contributor-free`

## Автоматизация (GitHub events)

> Dify запущен локально (`localhost`), поэтому GitHub webhook напрямую не дойдёт. 
> Watcher решает это: он опрашивает GitHub и запускает pipeline при новом issue.

### 1) Настройка
Создайте `scripts/.env.pipeline` (уже создан локально, в git не коммитится):

```env
DIFY_BASE_URL=http://localhost:3000/v1
ANYA_API_KEY=...
VANYA_API_KEY=...
BORYA_API_KEY=...
GITHUB_OWNER=Kalinins93
GITHUB_REPO=LLM-It-Team
# Опционально: чтобы watcher публиковал отчёт комментарием в issue
# GITHUB_TOKEN=ghp_xxx
POLL_INTERVAL_MS=30000
```

### 2) Запуск pipeline вручную
```bash
node scripts/pipeline.mjs "Добавить страницу логина с email и паролем"
```

### 3) Запуск watcher (события GitHub)
```bash
node scripts/watch-github.mjs
```
Оставьте watcher запущенным. Когда в GitHub создаётся новый issue — скрипт запустит цепочку Аня → Ваня → Боря.
Если задан `GITHUB_TOKEN`, итоговый отчёт будет опубликован комментарием в issue.