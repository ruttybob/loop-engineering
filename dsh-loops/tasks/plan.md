# Implementation Plan: `looping` — станок воркеров DSH

## Overview

Собрать личный скилл-пак `looping`: 7 user-invoked навыков + скрипты + шаблоны, которые превращают описание
повторяющейся задачи в работающего DSH-воркера. v1 покрывает **L1 (report-only)** и **L2 (repo-writer с worktree,
верификатором и публикацией через PR)**. Источник истины — `dsh-loops/SPEC.md` (v2).

Задачи записаны в `dsh-loops/tasks/todo.md` (markdown-цель; трекера в репозитории нет, `AGENTS.md` его не
назначает). Отклонение от дефолта `tasks/` в корне: корень — форк cobus со своей структурой, план относится
только к паку, поэтому задачи живут рядом со спекой.

## Architecture Decisions

- **Скрипты — Node `.mjs`** с единственной зависимостью `yaml` (devDep корня репо): bash 3.2 на macOS не тянет
  разбор YAML, а `worker.yaml` — источник истины.
- **Реестра нет**: статус воркеров — производное представление (скан cwd/.loops + ~/loops + `roots:`), а не файл,
  который может протухнуть.
- **Профиль — только машиносвязка** (bundles `dsh-base` + `dsh-headless`); вся композиция воркера едет в репо
  как `profile.patch.yml` и подаётся флагом `--patch`.
- **Три шага L2-тика оркеструет `run.sh`**: maker (sandbox) → verifier (sandbox, свежая сессия) → publish
  (вне sandbox). Агент не имеет сети и прав на публикацию; правило «один открытый PR» исполняет bash, а не промпт.
- **Патч заменяет config строки целиком** — каждая переопределяемая строка переписывает все свои ключи; это
  заложено в шаблоны, а не в голову исполнителя.
- **Пробы вперёд кода**: три задачи проб идут первыми, потому что три высокорисковых решения (симлинки скиллов,
  hooks pre-execute, worktree внутри `.loops/`) могут изменить дизайн скаффолда. Fail fast.

## Dependency Graph

```
Пробы (1,2,3) ────────────────► факты в references/harness-facts.md
                                      │
Контракт дома + шаблоны (4) ──────────┤
validate-pack (5) ────────────────────┤
                                      ▼
      ┌───────────────┬───────────────┬────────────────┐
   router (6)     interview (7)    spec (8)            │
      └───────────────┴───────────────┴────────────────┘
                                      │  (L1)
                      scaffold + профиль + run.sh (9)
                                      │
                        verify L1 (10) ──► accept (11)
                                      │
                        ctl L1 (12) ──► install в пресет (13)
                                      │
                            ── L1-пилот неделя (человек) ──
                                      │  (L2)
                      worktree + isolation (14)
                                      │
                        верификатор + попытки (15)
                                      │
                        hooks pre-execute (16)
                                      │
                        publish.sh + AYCE (17)
                                      │
                        verify L2 + test/accept L2 (18)
                                      │
                        ctl L2 (19)
                                      │
                       ── L2-пилот ybg: PR ──
                                      │
                  обобщённость: глобальный L1 (20) ──► ревизия PLAN.md (21)
```

## Task List

### Phase 0: Пробы (fail fast)

- [ ] Task 1: Пробы профиля и скиллов (симлинки, `baseUrl` в overlay, `includeDefaultRoots: false`)
- [ ] Task 2: Пробы конфигов (ключи sessions/storages, точные row id для disable, детерминизм env)
- [ ] Task 3: Пробы L2 (worktree в `.loops/`, hooks pre-execute, `gh` под cron-окружением)

### Checkpoint A: Пробы
- [ ] Каждая проба имеет ответ + evidence в `references/harness-facts.md`
- [ ] Для трёх рискованных решений зафиксирован вердикт «работает / fallback такой-то»
- [ ] Если факт противоречит спеке — спека поправлена (отдельной правкой, с отметкой)

### Phase 1: Субстрат

- [ ] Task 4: Контракт дома и схема `worker.yaml` + базовые шаблоны (L1)
- [ ] Task 5: `scripts/validate-pack.mjs` + негативный тест

### Checkpoint B: Субстрат
- [ ] `node dsh-loops/scripts/validate-pack.mjs` → exit 0
- [ ] Негативная проверка: испорченный frontmatter → exit 1 с внятным сообщением
- [ ] Схема и шаблоны зафиксированы, спека §2.2 им соответствует

### Phase 2: Авторинг (L1)

- [ ] Task 6: скилл `looping-router`
- [ ] Task 7: скилл `looping-interview`
- [ ] Task 8: скилл `looping-spec` + материализация дома

### Checkpoint C: Авторинг
- [ ] Цепочка router → interview → spec пройдена на кейсе `ybg-briefs`
- [ ] Дом содержит валидный `worker.yaml`, `spec.md`, `.gitignore`, `notes.md`
- [ ] Человек прочитал спеку и подтвердил

### Phase 3: L1 — рождение воркера

- [ ] Task 9: `scripts/scaffold.mjs` (L1) + скилл `looping-scaffold`
- [ ] Task 10: `scripts/verify.mjs` (L1) + скилл `looping-test`
- [ ] Task 11: скилл `looping-accept` + `references/accept-checklist.md`

### Checkpoint D: L1 рождён
- [ ] `--dump-config` показывает наши пиннинги (tools/approval/sandbox/skills/sessions)
- [ ] Ручной `run.sh` даёт непустой Brief, envelope, запись в run-log
- [ ] `verify.mjs` зелёный; негативные проверки (пустой stdout, запись вне sink) краснеют
- [ ] `accept` пройден, `worker.yaml` содержит `status: accepted`, триггер НЕ поставлен

### Phase 4: Эксплуатация

- [ ] Task 12: `scripts/ctl.mjs` (L1: status/install/pause/resume/remove) + скилл `looping-ops`
- [ ] Task 13: `scripts/install.mjs` (пак → пресет) + первый живой прогон стадий из сессии

### Checkpoint E: L1 в эксплуатации
- [ ] `ctl.mjs status --all` находит пилота; `pause` короткозамыкает тик (exit 0 без dsh)
- [ ] `remove` ничего не выполняет (ФС не изменилась)
- [ ] Скиллы пака видны в новой сессии
- [ ] Человек поставил cron; стартовала неделя наблюдения

### Phase 5: L2 — пишущий воркер

- [ ] Task 14: worktree + `isolation` в скаффолде и `.gitignore`
- [ ] Task 15: верификатор: патч, скилл, вердикты, попытки, эскалация
- [ ] Task 16: hooks `pre-execute` — механический запрет push/PR/merge/force
- [ ] Task 17: `bin/publish.sh` + вызов из `run.sh` (AYCE, без авто-мержа)
- [ ] Task 18: `verify.mjs` L2-бар + L2-ветки `looping-test` / `looping-accept`
- [ ] Task 19: `ctl.mjs` L2 (worktree/PR в status, install, remove)

### Checkpoint F: L2 работает
- [ ] Три зелёных dry-run тика при `publish: false`, ноль пушей и PR (`git ls-remote`, `gh pr list`)
- [ ] `git status` целевого репо до и после тика совпадает
- [ ] Попытка `git push` из сессии maker'а отклонена (evidence в `run.log`)
- [ ] После включения публикации — ровно один открытый PR, повторный тик доливает в ту же ветку
- [ ] Красный `verify.commands` → 3 попытки → Brief «нужен человек», worktree сохранён

### Phase 6: Пилоты и закрытие

- [ ] Task 20: глобальный L1-воркер (git/files) за ≤ 15 минут — тест обобщённости
- [ ] Task 21: ревизия `PLAN.md` под спеку + отчёт по неделе L1-пилота

### Checkpoint Complete
- [ ] Все критерии успеха §8 спеки выполнены
- [ ] `validate-pack.mjs` зелёный, `npm run validate:registry` зелёный
- [ ] Спека обновлена по факту (если реализация разошлась — расхождение записано)

## Risks and Mitigations

| Риск | Влияние | Митигация |
|---|---|---|
| Загрузчик не видит симлинкнутые скиллы | High | fallback: `install.mjs` копирует каталоги, `--force` лечит дрейф. Решается Task 1 |
| `hooks`/`pre-execute` не работает в headless | High | Публикация уже вынесена из агента (Task 17), запрет деградирует до процедурного + тест-бар ловит попытки. Вердикт — Task 3, отметить в спеке §2.11 |
| Вложенный worktree конфликтует с main worktree/`.gitignore` | Med | fallback: worktree в `~/loops/.worktrees/<id>` + запрет записи в main tree через hooks. Решается Task 3 |
| `gh` из cron не достаёт keyring | High | fallback: PAT в gitignored `.env` дома или launchd вместо cron. Решается Task 3 |
| cron-окружение без `node`/`dsh`/`bd`/`gh` в PATH | Med | `run.sh` выставляет PATH и абсолютные пути явно (Task 9) |
| Стоимость L2-тика: до 3×(maker+verifier) вызовов | Med | `budget` в `worker.yaml`, `publish: false` на старте, invocation limit в accept (Task 11) |
| Спека и шаблоны расходятся | Med | `validate-pack.mjs` (Task 5) + правило правок §2.7 спеки |
| L2-пилот заденет рабочий репозиторий | High | worktree ТОЛЬКО в доме; publish вне агента; тест-бар проверяет чистоту main tree |

## Open Questions (нужно подтверждение человека)

- Порог включения публикации: три зелёных тика подряд — выбрано мной, менять?
- Публикует `run.sh`, а не агент — подтверждено? (Альтернатива: агент вызывает `publish.sh` сам.)
- Effector-L2 (внешние побочки) остаётся в v2 — или нужен в v1?

## Parallelization Opportunities

- **Task 1, 2, 3 — параллельно** (разные области, общий только файл фактов; писать в него последовательно).
- **Task 6, 7, 8 — после Task 4/5**; могут идти параллельно, но текст скиллов лучше писать последовательно (общий словарь).
- **Task 14–19 — строго последовательно**: все трогают `scaffold.mjs` / `run.sh`.
- **Task 20 — после Task 13**; **Task 21 — в конце**.
