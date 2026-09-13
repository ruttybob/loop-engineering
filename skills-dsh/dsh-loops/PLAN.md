# dsh-loops — план переработки в трекер-агностичный скилл-пак конструирования лупов

Статус: черновик v1 (2026-09-13). Сырьё лежит рядом: `humanlayer/`, `cobus-templates/`, `cobus-docs/` (см. SOURCES.md).
Цель этого документа: зафиксировать, ЧТО мы строим из этого сырья, и какие паттерны с рынка заимствуем.

---

## 1. Проблема

Существующие пакеты решают создание лупов наполовину:
- **cobusgreyling/loop-engineering** — отличная дисциплина эксплуатации (L1→L2→L3, STATE.md,
  чек-лист приёмки, бюджеты), но создание своего лупа = ручное заполнение шаблонов; CLI разворачивает
  только 8 фиксированных паттернов; рантайм привязан к Claude Code/Grok/GH Actions.
- **humanlayer design-control-loop** — лучший интервью-процесс (сенсор/контроллер/актуатор,
  PR bounding, memory-файл), но выход всегда один: GitHub Actions + coding-agent + PR.
- **mattpocock loop-me** — правильный словарь проектирования (trigger/checkpoint/push right/brief),
  но только спеки, ноль исполнения.

Ни один не даёт: «опиши повторяющуюся задачу → получил работающий луп под МОЙ планировщик и МОЙ трекер».

## 2. Целевой дизайн скилл-пака

Три независимых слоя, разделённые контрактами:

```
[Дизайн]         интервью (grilling) → заполненный pattern-spec
[Трекеры]        адаптеры источников: beads | GitHub | Linear | Jira | файлы | «нет»
[Планировщики]   адаптеры запуска: cron | launchd | Hermes cronjob | GH Actions (опц.)
                        ↓ всё склеивается через
                 STATE.md + run-log + budget (state spine, из cobus)
```

**Контракт источника (sensor)**: `collect() → [{id, source, kind, title, url, age, signals}]` —
нормализованный фид из любого трекера. Интервью спрашивает «где живут задачи?» и выбирает адаптер;
трекер — параметр, не аксиома.

**Контракт запуска (trigger)**: `{schedule: "1d"|cron-expr} | {event: webhook/launchd-watch} | {manual}`.
Один и тот же spec исполняется launchd на маке, cron на сервере или Hermes cronjob —
 spec описывает ЧТО делать, адаптер — КАК разбудить.

**Контракт вывода (sink)**: L1 — Brief человеку (чат/файл/почта); L2+ — опционально запись
в трекер (комментарий/тикет/PR) через тот же адаптер.

### Состав скиллов (черновой)

| Скилл | Роль | Из чего собирается |
|---|---|---|
| `loop-interview` | grilling-сессия → pattern-spec | словарь loop-me + таксономия control-loop (humanlayer) + 10 секций pattern-template (cobus) |
| `loop-accept` | гейт приёмки спека→запуск | 9-секционный чек-лист cobus + PR bounding-правило humanlayer |
| `loop-scaffold` | разворачивание файлов лупа под выбранный планировщик | pattern-template + STATE/budget/run-log шаблоны cobus + маппинг-таблица рантаймов |
| templates: `loop-triage`, `verifier`, `loop-budget` | кубики рантайма | копия cobus, минус привязка к `/loop` TUI |

### Правила, наследуемые без изменений
- L1 report-only первая неделя; L2 только после недели чистого triage (cobus).
- maker ≠ checker; реализатор не помечает свою работу сделанной (cobus/humanlayer).
- Push right: один поздний чекпоинт, Brief вместо сырого дампа (loop-me).
- Бюджет + kill-switch обязательны (cobus).
- Один открытый артефакт на луп по умолчанию (humanlayer PR bounding → обобщить до «bounding»).

## 3. Рыночный инвентарь паттернов (ресёрч 2026-09; проверено живыми фетчами)

### 3.1 Сообщество (X/блоги)

> Полный скомпилированный инвентарь этой секции — в `research-community-inventory.md`
> (классификация «примитив / рецепт / субстрат» + карта компонуемости по слоям design/build/operate).
- **Ralph Wiggum loop** — Geoffrey Huntley (ghuntley.com, 2025-07). `while true; cat PROMPT.md | agent; git commit -a`; грязный git-репо как память; останавливается по бюджету. Вырос в семейство (ISO-ralph, loom-оркестратор параллельных ralph-лупов с аудитом). **Заимствовать**: файл-промпт + git как минимальный state; луп не обязан быть умным, чтобы быть полезным.
- **Continuous Claude** — AnandChowdhary/continuous-claude (OSS). while-луп + ветка на итерацию + PR + `gh pr checks` + merge/discard + «письмо следующей итерации» (TASKS.md). **Заимствовать**: неудачная итерация не бесполезна, если её знания выживают в файле; CI как независимый verifier.
- **Cowboying / параллельные агенты** — Peter Steinberger (steipete.me). Агенты на изолированных worktrees, человек — диспетчер и ревьюер. **Заимствовать**: worktree-изоляцию для любых пишущих лупов; orchestration tax (сколько параллельных лупов человек способен вычитывать — потолок фермы).
- **«Я шиплю код, который не читаю» (Clawd)** — Pragmatic Engineer. Край спектра автономии; антипример для дефолта, маркер верхнего риска. **Заимствовать**: только как пункт шкалы L3 с явным предупреждением.
- **Addy Osmani: Loop Engineering / Harness Engineering / Factory Model** (addyosmani.com/blog). Луп = harness + schedule + state + verification chain; 6 примитивов (scheduling, worktrees, skills, connectors/MCP, maker/checker sub-agents, memory/state); intent debt, comprehension debt, cognitive surrender. **Заимствовать**: словарь примитивов для интервью (вопрос «какой из 6 примитивов тебе нужен?»).
- **Anthropic, Building Effective Agents** (anthropic.com/engineering). Примитивы: chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer; «начинай просто». **Заимствовать**: evaluator-optimizer как имя для maker/checker-лупов; принцип «не добавлять сложность без нужды» — в loop-accept.

### 3.2 Платформы (закрытые/официальные)
- **GitHub Agentic Workflows (gh-aw)** — github/gh-aw. Markdown-воркфлоу с YAML-frontmatter, компилируются в Actions; агент read-only+sandboxed, записи только через validated safe-outputs. Богатейший каталог паттернов (проверено из `.github/aw/workflow-patterns.md` и `triggers.md`):
  - **High-Volume Triage & Escalation**: дешёвый классификатор первым шагом; уверен → noop/safe-output; не уверен → эскалация основному агенту. **Заимствовать обязательно** — это ядро нашего loop-triage.
  - **All You Can Eat**: максимум один несъеденный артефакт на луп; `skip-if-match` на открытый item; `expires` против голода; «учись у закрытых айтемов» (close-reason = сигнал). **Заимствовать как дефолт bounding для репортных лупов.**
  - **Semi-Active Agent**: schedule + события одновременно (просыпается по тику ИЛИ по факту). **Заимствовать в контракт trigger** (у нас: `{schedule} ∪ {event}`).
  - **Fuzzy scheduling** («по будням утром» вместо голого cron) — в интервью спрашивать каденс словами, компилировать в cron/launchd/calendar.
  - PM Stakeholder Digest, QA Coverage, DB Migration Safety, Release Automation (classic+agent гибрид), Cross-Repo — готовые примеры наполнения секции Cycle.
- **awesome-continuous-ai** — githubnext. Каталог категорий: continuous triage / documentation / code review / commenting / optimization / test improvement / research / team communication / moderation. **Заимствовать**: как каталог «типовых лупов» на второй вкладке интервью («выбери близкий класс — начнём с него»).
- **Cursor Automations** — schedule- и event-триггеры (GitHub/GitLab/Slack/webhooks/Linear), маркетаус шаблонов (find-bugs, daily-digest…). Подтверждает форму «trigger+prompt+tools+scope» как универсальный UI лупа. **Заимствовать**: форму описания лупа одной строкой.
- **Devin Automations / Scheduled Sessions** — schedule+event-триггеры, conditions, invocation limits. **Заимствовать**: invocation limit как имя для бюджетного параметра «максимум прогонов в окно».
- **Factory.ai Custom Automations** — аналогичная форма. Ничего уникального сверх перечисленного.
- **Linear Agent / Atlassian Rovo / YouTrack AI** (из транскриптов ресёрча) — агенты, живущие внутри конкретного трекера (триггеры по упоминанию/событиям тикета). Полезны как антипример: tracker-bound по построению; dsh-loops существует именно чтобы развязать логику лупа от трекера.
- **lanes.sh «Loop Engineering»** (2026-07-22) — сводка с рыночной полемикой: «верификатор — это вся игра» (Cherny: «может ли агент запустить то, что сделал?»); context minimalism (Cat Wu): чистый контекст на единицу работы, не растущая история. **Заимствовать**: два вопроса в loop-accept: «какой объективный сигнал done?» и «что обнуляет контекст между прогонами?».

### 3.3 Уже в стейджинге (сырьё)
- cobus: discipline-слой (см. §2); humanlayer: interview-слой; loop-me: словарь Brief/checkpoint.

### 3.4 Куда не идём
- Hardware-фермы (Mac mini кластеры) — субстрат, не паттерн; вне скоупа скиллов.
- Автономия без verifier (Clawd-стиль) — не дефолт, только маркированный L3.
- Привязка к конкретному TUI-скедулеру (`/loop N` в Claude Code/Grok) — заменяется контрактной таблицей рантаймов.

## 4. План работ (фазы)

1. **Фаза A — loop-interview** (ядро). Собрать grilling-скилл: словарь loop-me (trigger/checkpoint/push-right/brief) + вопросы control-loop (set point/sensor/controller/actuator из humanlayer) + выбор трекера-адаптера и планировщика + выход = заполненный pattern-spec. Критерий готовности спека — из loop-me: «исполнитель построит, не спросив ни одного вопроса».
2. **Фаза B — loop-scaffold**. Маппинг spec→файлы: STATE.md/budget/run-log (cobus-шаблоны), скрипт-сенсор по выбранному адаптеру, юнит запуска (launchd plist | cron line | hermes cronjob | GH Action). Таблица рантаймов — в references.
3. **Фаза C — loop-accept**. Чек-лист 9 разделов cobus + добавки: bounding (AYCE-правило), invocation limits, «что обнуляет контекст», fuzz-расписание компилируется в выбранную систему.
4. **Фаза D — обкатка на своём кейсе**: «трекеры → daily Summary → прогон комментариев/коммитов апстрима» как первый луп (L1 report-only, Brief утром).
5. **Фаза E — вынос паттернов gh-aw в references** (triage-эскалация, AYCE, semi-active, digest) как примеров наполнения.

## 5. Открытые вопросы (решить до Фазы A)
- Язык скиллов: писать по-английски (стандарт packs) — да/нет?
- Куда пишет Brief: чат Hermes / файл в ~/hermes / оба?
- Первый адаптер: beads (уже в build-скилле) или GitHub Issues?
- Нужен ли отдельный скилл `loop-ops` (эксплуатация: пауза/аудит/стоимость) или это раздел scaffold?
