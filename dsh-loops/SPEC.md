# Spec: `looping` — станок воркеров DSH

Статус: draft v2 (2026-09-14). **L2 включён в v1.** Ждёт ревью.
Источник решений — grilling-сессия + четыре разведки по харнессу (профили/пресеты, tools, размещение профилей,
sandbox/approval/hooks). `PLAN.md` в этом каталоге — ранняя версия замысла; его ревизия делается отдельным коммитом.

## Phase 0 (scope check): пропущен

Одна способность, а не несколько. Стадии пайплайна (router → interview → spec → scaffold → test → accept → ops)
не шиппятся и не проверяются по отдельности: скелет без авторинга бесполезен, авторинг без верификации не даёт
работающего воркера, ops без воркеров нечего обслуживать. Это внутренняя последовательность одной способности
«описал повторяющуюся задачу → получил работающего воркера», поэтому карта модулей не требуется. Порядок
сборки — в Phase 2 (Plan).

## 1. Objective

Личный скилл-пак для DSH: превращает описание повторяющейся задачи в **работающего воркера** — изолированного
DSH-исполнителя, который тикает по расписанию, пишет Brief человеку и ведёт своё состояние. Станок — цепочка
model-invoked навыков: стадии перетекают друг в друга хвостовой инструкцией `Next stage`, артефакт передаётся
через файл, гейт между стадиями — стоп-условие хвоста (пройден только явным ответом человека; короткое
«ок»/«да» достаточно). Решение владельца 2026-09-14.

Две автономии в v1:

- **L1 (report-only)** — читает, пишет Brief, ничего не меняет. Сенсоры: `beads`, `git/files`.
- **L2 (repo-writer)** — меняет код в изолированном worktree целевого репозитория, проходит объективную
  верификацию и публикует изменения веткой/PR. Пилот — на `~/pets/ybg`.

**Пользователь:** один человек (владелец машины) в своих DSH-сессиях. Пак не публикуется.

**Победа:** L1-воркер тикает неделю; L2-воркер проходит dry-run тики, затем открывает PR, который человек мержит;
второй воркер в другом режиме размещения создаётся за ≤ 15 минут.

**Словарь:** *воркер* (исполнитель одного лупа), *тик* (один прогон), *дом* (каталог воркера),
*машиносвязка* (профиль + триггер на конкретной машине), *станок* (этот пак), *брифинг* (Brief человеку),
*maker/checker* (автор изменения и независимый верификатор), *bounding* (правило «один открытый артефакт»).

## 2. Design contract

### 2.1 Оси, режимы размещения, ноль реестра

- **Режим размещения** (`home.mode`): `global` → `~/loops/<id>/`; `local` → `<repo>/.loops/<id>/`.
  Локальные воркеры коммитятся в свой репо и переезжают на другую машину клоном.
- **`id` глобально уникален** = имя dsh-профиля = ключ всех файлов. Формат `^[a-z][a-z0-9-]*$`.
  Дефолт для локального — `<имя-репо>-<имя>`.
- **Реестра нет.** Источник истины — `worker.yaml` в доме воркера. Список воркеров — производное представление:
  скан `cwd/.loops/*` + `~/loops/*` + опциональные `roots:` из `~/loops/config.yaml`.
- **Три оси** (размечает `looping-router`): автономия, источник, триггер.

| Ось | v1 генератор | Отказ |
|---|---|---|
| Автономия | `L1` report-only, `L2` repo-writer | `L3` (риск-режим), `L2-effector` (внешние побочки: пост в MM, комментарий в трекере) |
| Источник | `beads`, `git/files` | `jira`, `mattermost` |
| Триггер | `cron`, `launchd` | `beads`-событие, `GH Actions` |

Отказ всегда явный: скаффолд называет причину («L2-effector появится вместе с sink-адаптерами»), а не молчит.

### 2.2 Анатомия дома воркера

```
<home>/                          global: ~/loops/<id>/     local: <repo>/.loops/<id>/
├── worker.yaml                  # истина: id, mode, autonomy, source, trigger, sink, artifacts[],
│                                # models{maker:{provider,model}, verifier:{provider,model}}, budget{},
│                                # verify{commands[]},
│                                # isolation{mode,baseBranch}, publish(bool), retries(n),
│                                # status, paused, createdAt
├── spec.md                      # человеческая спека
├── notes.md                     # заметки интервью
├── profile.patch.yml            # композиция maker-сессии
├── profile.verify.patch.yml     # композиция verifier-сессии (L2)
├── bin/publish.sh               # публикация; запускает run.sh, НЕ агент (L2)
├── hooks/                       # hooks.json (правила CC-формата) + deny-скрипт (L2)
├── skills/<id>/SKILL.md         # процедура maker
├── skills/<id>-verifier/SKILL.md# процедура checker (L2)
├── run.sh                       # оркестратор тика
├── post-run.sh                  # user-owned хук; скаффолд НИКОГДА не перезаписывает
├── worktree/                    # git worktree целевого репо (L2, gitignored)
├── STATE.md                     # spine (cobus)
├── loop-run-log.md              # журнал прогонов (cobus)
├── loop-budget.md               # бюджет + kill-switch (cobus)
├── loop-constraints.md          # ограничения воркера (cobus)
├── briefs/                      # Brief-файлы (sink v1)
├── verdicts/                    # вердикты верификатора, по одному на попытку (L2)
├── runs/<ts>.json               # машинный конверт тика
├── runs/<ts>.verify.log         # полный вывод верификатора (L2)
├── run.log                      # stdout+stderr прогонов
├── sessions/  storages/         # перенаправленные корни DSH
└── .gitignore                   # local: коммит спек/скиллов/run.sh/spine; игнор worktree, runs, briefs, logs, sessions
```

Коммитятся: `worker.yaml`, `spec.md`, `notes.md`, `profile*.patch.yml`, `hooks/`, `bin/`, `skills/`, `run.sh`,
`STATE.md`, `loop-run-log.md`, `loop-budget.md`, `loop-constraints.md`.
Игнорируются: `worktree/`, `briefs/`, `verdicts/`, `runs/`, `run.log`, `sessions/`, `storages/`.

### 2.3 Машиносвязка (то, что не едет с репо)

- **Профиль** `~/.dsh/profiles/<id>/` — создаётся записью `package.json`:
  `{"name":"dsh-profile-<id>","private":true,"dsh":{"profile":{"bundles":["@deepseek-ai/dsh-base","@deepseek-ai/dsh-headless"]}}}`.
  Ничего воркерского в профиле нет; `cordis.yml`, `node_modules`, `.dsh-module-fallback` харнесс создаёт сам.
- **Композиция** едет в репо как `<home>/profile.patch.yml` (+ `profile.verify.patch.yml` для L2) и подаётся
  флагом `--patch` при каждом вызове — санкционированный overlay после слоя профиля.
- **Launcher** — путь к чекауту харнесса (`DSH_REPO`) в `worker.yaml`; из него `run.sh` запускает CLI напрямую.
  Записывается при `looping-ops install`. Без него тик унаследует чужой cwd и песочница будет не там (§2.4).
- **Триггер** — строка `cron` с маркером `# looping:<id>` или launchd-плист `com.looping.<id>`.
  Ставит и снимает **человек**; `looping-ops install <id>` воссоздаёт профиль и worktree, печатает команды.
- **Статус** — живая проверка: профиль существует? триггер присутствует? worktree на месте (L2)?

### 2.4 Тик

`run.sh` — самодостаточный bash (без зависимостей от пака), всегда `cd "$(dirname "$0")"`, потому что
`--workdir` в DSH не существует. Пауза короткозамыкает тик: `paused: true` → exit 0 без вызова dsh.

**Launcher — критично.** Тик запускается **напрямую, минуя шим `dsh`**: шим делает `cd` в чекаут харнесса, а
headless берёт cwd сессии из `process.cwd()` — значит через шим дом воркера не станет ни рабочим каталогом, ни
зоной записи песочницы, и Brief некуда будет писать (факты — `references/harness-facts.md`, Task 1). Рабочая форма:

```bash
LAUNCH() { "$DSH_REPO/node_modules/.bin/tsx" "$DSH_REPO/apps/cli/src/bin.ts" "$@"; }
```

где `DSH_REPO` — путь к чекауту харнесса, записанный машиносвязкой (§2.3).

**L1:**

```
1. out=$(LAUNCH --profile <id> --patch profile.patch.yml "<директива maker>")
2. stdout → briefs/<ts>.md и >> run.log ; stderr → run.log
3. runs/<ts>.json ; 4. post-run.sh ; 5. exit <код dsh>
```

**L2 (три шага, порядок обязателен):**

```
1. MAKER    LAUNCH --profile <id> --patch profile.patch.yml "<директива maker>"
            sandbox: пишет только внутрь дома (worktree/ и state) — main tree недоступен
2. VERIFIER LAUNCH --profile <id> --patch profile.patch.yml --patch profile.verify.patch.yml "<директива checker>"
            свежая сессия; запускает verify.commands в worktree; вердикт → verdicts/<ts>-<n>.json
            вывод → runs/<ts>.verify.log
3. PUBLISH  bash bin/publish.sh   ← из run.sh, ВНЕ sandbox, только если вердикт pass и publish: true
4. runs/<ts>.json (maker + verify + publish) ; 5. post-run.sh ; 6. exit 0|1
```

- **Попытки:** пара maker+verifier = одна попытка; по умолчанию `retries: 3` на айтем за тик. После третьей
  неудачи — запись в `loop-run-log.md`, Brief «нужен человек», айтем помечается в `STATE.md`, **worktree не
  сбрасывается** (в нём улики), воркер перестаёт трогать этот айтем до вмешательства человека.
- Директива тика короткая: назвать скилл, потребовать обновить `STATE.md` и `loop-run-log.md`.
- **Модель выбирается на воркера и герметично**: `worker.yaml.models {maker, verifier}` — пары
  «маршрут провайдера + id модели» (`deepseek-official`/`deepseek-v4-pro`, `zai`/`glm-5.3`, …). Скаффолд
  переносит их в `profile.patch.yml` и `profile.verify.patch.yml`, то есть модель едет вместе с воркером.
  **Важно:** сам по себе патч модель не пинит — `settings.yaml` перебивает композицию, поэтому воркерский
  патч обязан ещё и изолировать пользовательский слой (`settings: disabled: true`); иначе выбор молча
  игнорируется. `runs/<ts>.json` фиксирует модель каждого шага: иначе через месяц не понять, чей тик дал Brief.
- `post-run.sh` — единственный user-owned шов; правки в нём выживают ре-скаффолд.
- Headless пишет финальный ответ только в stdout, exit 0 только при `completed`; сессия персистится в дом.

### 2.5 Композиция воркера (`profile.patch.yml`)

Патч **заменяет config строки целиком**, поэтому каждая переопределяемая строка переписывает все свои ключи.

| Строка | Значение для воркера | Зачем |
|---|---|---|
| `tools` | `mode: native` | `code-runtime` (PTC) не изолирован — `import('node:fs')` обходит sandbox; в native он не виден модели |
| `approval` | `policy: never` | в headless нет ответчика: `ask` даёт `unavailable`, `never` — детерминированный отказ; модель не жжёт ходы на эскалации |
| `sandbox-policy` | `mode: workspace-write`, `workspaceRoot: process.cwd()` | зона записи = дом; **запись вне неё отклоняется** (fs и ядро). `process.cwd()` здесь = cwd сессии — то есть дом **только при прямой инвокации** (§2.4) |
| `permission` | своя таблица пресетов (`looping: workspace-write + never`) + `defaultPreset: looping` | сервис пресетов **падает на boot**, если дефолты sandbox+approval не совпадают ни с одним пресетом; дефолтная таблица знает только `workspace-write+ask` и `danger-full-access+never` — без этой строки воркер не стартует (проба №10) |
| `skill-filesystem` | `includeDefaultRoots: false`, `customSkillDirs: [cwd + '/skills']` | воркер видит только свои процедуры — воспроизводимость |
| `session-persistence-jsonl` | `root: cwd + '/sessions'` | Q17: интерактивная история не тонет в автоматическом шуме |
| `storage-json` | `root: cwd + '/storages'` | то же |
| `settings` | `disabled: true` | **обязательно для пиннинга модели**: без этого пользовательский `settings.yaml` перебивает композицию, и выбор модели молча игнорируется |
| `agent-default-model` | `provider` + `model` из `worker.yaml.models` | единственный селектор модели; в headless нет ни флага, ни env для неё |
| провайдерская строка (`llm-deepseek` / `llm-pi-ai`) | `reasoningEffort` (deepseek) / `providers` (pi-ai) | усилие и профили pi-ai задаются здесь; `reasoningEffort` есть и на строке провайдера, хотя в схеме *селектора* его нет |
| `hooks` (`hooks-claude-code`, только L2) | `insert:`-строка, `configPath` → `hooks/hooks.json` | механический запрет `git push`, `gh pr create/merge`, `--force`; deny в headless блокирует bash-команду до исполнения (проба №7) |
| `tool-subagent-control`, `tool-subagent-list-agents`, `tool-subagent`, `tool-subagent-fork`, `tool-workflow`, `tool-goal`, `tool-ralph`, `tool-web` | `disabled: true` | воркер — не оркестратор (точные id — проба №5) |
| `plan-mode` | `disabled: true` | убирает тул `exit_plan_mode` (план-режим интерактивен, headless-воркеру не нужен) — решение владельца 2026-09-14; `job_*` (строка `tool-jobs`) при этом **оставлены** — решение владельца |

`system-prompt` не патчим: роль живёт в воркерском скилле, задача — в аргументе `run.sh`.
Пиннинг `tools`/`approval`/`sandbox-policy` литеральными значениями делает окружение воркера детерминированным:
экспортированные в шелле `DSH_TOOLS_MODE` / `DSH_PERMISSION_MODE` не влияют (проба №10: дампы с env и без
идентичны; `DSH_TOOLS_MODE` в коде вообще не существует, `DSH_PERMISSION_MODE` читает только subagent-acp).
`!!js` в overlay-патче вычисляется (проба №2), поэтому `process.cwd()`-идиомы переносимы между машинами;
`--dump-config` вычисленные значения не показывает и сервисы не конструирует — пиннинги проверяют по
литералам, а жизнеспособность композиции — живым boot (проба №10).

**Модели по умолчанию (v1)** — значения `worker.yaml.models`, подтверждены владельцем:

| Роль | Маршрут + модель | Почему |
|---|---|---|
| L1 (брифы, триаж) | `deepseek-official / deepseek-v4-flash` | по описанию каталога: «fast, efficient, economical; routine or parallel tasks» |
| L2 maker (правка кода) | `deepseek-official / deepseek-v4-pro` | «stronger agentic coding, difficult reasoning; complex or quality-critical tasks at higher cost» |
| L2 verifier | `zai / glm-5.3` | **другая семья**, не DeepSeek: разные семьи не делят слепые пятна (§2.10) |

Verifier на pi-ai-маршруте означает, что его профиль провайдера переписывается в `profile.verify.patch.yml`:
при `settings: disabled` маршруты `zai`/`yadro`/`openrouter` больше не приходят из пользовательского
`settings.yaml` (проба №13).

### 2.6 Артефакты тика и бар теста

- **Артефакты** объявлены в спеке/`worker.yaml`: `artifacts: [{name, path, format, required}]`. Пишет их воркер;
  станок только объявляет и проверяет.
- **Бар `looping-test`, L1** (все условия): exit 0 ∧ stdout непустой ∧ все `required` артефакты обновлены ∧
  запись в `loop-run-log.md` ∧ ни одной записи вне объявленных sink-путей.
- **Бар `looping-test`, L2** (дополнительно): `verify.commands` выполнены в worktree с exit 0 ∧ вердикт
  верификатора `pass` ∧ **main working tree целевого репо чист** (`git status` до и после тика совпадает) ∧
  при `publish: false` — ни пуша, ни PR.
- `runs/<ts>.json` — конверт для `looping-ops` и будущего chaining; парсить `run.log` регулярками не нужно.

### 2.7 Пайплайн стадий (model-invoked, перетекают хвостами; решение владельца 2026-09-14)

| Стадия | Вход | Выход | Гейт |
|---|---|---|---|
| `looping-router` | описание задачи словами | разметка трёх осей + ветка | человек подтверждает ветку |
| `looping-interview` | ветка | `notes.md` (что автоматизируем, какая реализация) | человек отвечает |
| `looping-spec` | notes | `spec.md` + `worker.yaml` + дом | человек ревьюит спеку |
| `looping-scaffold` | spec + worker.yaml | профиль, патчи, `run.sh`, скиллы maker/verifier, `bin/publish.sh`, hooks, worktree, spine | L2 без `verify.commands` или `isolation.mode: worktree` → **отказ** |
| `looping-test` | дом | прогон тика + отчёт по условиям §2.6 | все условия зелёные |
| `looping-accept` | зелёный тест | чек-лист + `status: accepted` | человек ставит триггер руками |
| `looping-ops` | дом/скан | `status`/`install`/`pause`/`resume`/`remove` | — |

**Хвост стадии (`Next stage`).** Каждый скилл стадии кончается секцией `Next stage`: (1) какой артефакт
произведён и что следующим шагом проверяется; (2) стоп-условие — гейт из таблицы: не пройден ⇒ стоп и вопрос
человеку, пройден (явный ответ; «ок»/«да» достаточно, тишина и уклончивое «наверное» — нет) ⇒ (3) вызов
следующего скилла по точному имени. Карта преемников: `router → interview → spec → scaffold → test → accept →`
(человек ставит триггер руками; постоянная эксплуатация — `looping-ops` как стоячая поверхность, не звено
цепочки). Вход в цепочку — `looping-router` с широким описанием-триггером; описания остальных стадий узкие
(«стадия N пайплайна looping; вызывается хвостом предыдущей стадии или явно `/looping-<имя>`»), чтобы цепочка
не ложнопробуждалась на посторонних репликах. Явная инвокация стадии вне цепочки допустима: первым шагом
стадия проверяет свой артефакт-предусловие. Воркер ничего из этого не видит: его патч герметичен
(`includeDefaultRoots: false`, проба №6) — цепочка существует только в сессиях владельца.

**Правки после приёмки:** любая правка `spec.md` → повторный `looping-test`; повторная приёмка — при изменении
`trigger`, `budget`, автономии, `sink` или **включении `publish`** (включение публикации = смена автономии).

**`looping-accept`** = 9-секционный чек-лист cobus + добавки: bounding «максимум один открытый артефакт»
(AYCE), invocation limit, «что обнуляет контекст между прогонами», компиляция fuzzy-расписания в cron/launchd,
для L2 — наличие объективного сигнала, политика попыток, `publish: false` на старте, наличие hooks-правил,
осознанный выбор модели и связь `models` с `budget.dailyCap` (тот же cap для дорогой и дешёвой модели — разный счёт).

### 2.8 `looping-ops`

- `status [--all]` — скан cwd/.loops + ~/loops (+ `roots:`), живая проверка профиля, триггера и worktree;
  для L2 показывает ветку, открытый PR, состояние worktree (чистый/грязный/протух), остаток попыток.
- `install <id>` — идемпотентная машиносвязка: создать профиль, создать worktree (если L2 и отсутствует),
  напечатать команды установки триггера.
- `pause|resume <id>` — флаг `paused` в `worker.yaml`; `run.sh` короткозамыкает тик (история триггера цела).
- `remove <id>` — печатает команды: снять триггер, `git worktree remove`, снести профиль, снести дом.
  Сам ничего не выполняет.

### 2.9 Изоляция изменений (worktree)

- **L2 repo-writer обязан** иметь `isolation: {mode: worktree, baseBranch: <main>}`; скаффолд отказывает без него.
- Worktree живёт **внутри дома**: `<home>/worktree/`, ветка `looping/<id>`. Причина не стилистическая:
  у `sandbox-policy` **один** `workspaceRoot`, и только так state и worktree попадают в одну зону записи.
- **Граница механическая, а не договорная** (при прямой инвокации CLI, §2.4): `sandbox-policy` отклоняет запись вне `workspaceRoot`
  (fs-инструменты — `FS_SANDBOX_DENIED`, bash — отказ на уровне ядра). Значит main working tree целевого
  репозитория для воркера **физически недоступен на запись**, хотя читать его он может (чтение не ограничено).
- `worktree/` попадает в `.gitignore` дома: вложенный worktree внутри `.loops/` не должен всплывать в `git status`.
- **L1 воркер worktree не нужен**: он ничего не пишет. Effector-воркеры (внешние побочки) получат свою форму
  изоляции (dry-run + лимиты) вместе с sink-адаптерами в v2.

### 2.10 Верификатор (maker ≠ checker)

- Верификатор — **отдельный вызов CLI** (не шим `dsh`, §2.4) в свежей сессии, со своим патчем и своим скиллом.
  Не subagent внутри сессии maker'а (тот же профиль ⇒ слабее изоляция) и не самопроверка в промпте (нарушает
  maker≠checker).
- **Модель верификатора по умолчанию отличается от модели maker'а**: та же модель проверяет собственные слепые
  пятна и систематически пропускает то же, что пропустил автор. Смена модели — дешёвая страховка; задаётся
  `models.verifier`.
- `profile.verify.patch.yml` сужает тулинг: те же sandbox и запреты, но без `tool-fs` (структурная запись) и,
  разумеется, без доступа к публикации.
- Верификатор: (1) прогоняет `verify.commands` в worktree, (2) смотрит диффом, решает ли изменение заявленную
  задачу или подгоняет тесты, (3) выносит вердикт `{pass|fail, reasons, evidence}` в `verdicts/`.
- Объективный сигнал обязателен: без `verify.commands` L2-воркер не генерируется. Тесты — не мнение модели.

### 2.11 Публикация и bounding

- **Публикует `run.sh`, а не агент.** `bin/publish.sh` вызывается из оркестратора вне sandbox, после зелёного
  вердикта. Агент не имеет ни доступа к скрипту, ни права на `git push` / `gh pr create` (hooks).
- **Hooks подтверждены пробой №7**: deny в headless блокирует bash-команду до исполнения, модель видит reason.
  Правила — `hooks/hooks.json` (JSON, формат Claude Code hooks; matcher по имени тулы `bash`, содержимое
  команды фильтрует deny-скрипт по stdin-пейлоаду). Битый файл правил = тихая деградация до «нет хуков», поэтому
  тест-бар дополнительно проверяет отсутствие пушей независимо от hooks.
- **Один открытый артефакт на воркер** (AYCE): ветка `looping/<id>`; если PR открыт — тик доливает коммиты в ту
  же ветку, новый PR не открывается. Открытие PR — только когда открытого нет.
- **Авто-мержа нет.** PR создаёт или обновляет `publish.sh`, мержит человек.
- **Поэтапная активация:** новый L2-воркер стартует с `publish: false` — maker и verifier работают, публикации
  нет. Публикация включается вручную после **трёх зелёных тиков подряд**, и это изменение требует повторного
  теста и повторной приёмки (§2.7).
- `publish.sh` отказывает: без зелёного вердикта, при force-push, при отсутствии изменений, при попытке писать
  в main.

### 2.12 Заимствования

cobus: STATE/budget/run-log spine, 9-секционный чек-лист, L1→L2 дисциплина, maker≠checker, bounding.
humanlayer: «читай репо прежде, чем спрашивать», control-loop таксономия, PR bounding.
loop-me: словарь (trigger/checkpoint/push right/brief), критерий «исполнитель построит, не спросив ни одного вопроса».
gh-aw: AYCE (`skip-if-match` на открытый артефакт), triage-эскалация при неуверенности.
Cursor/Steinberger: worktree-изоляция, «человек за гейтом, а не за каждым шагом».
CLI-флот loop-engineering не берём — только markdown-слой (концепцию worktree берём, `tools/loop-worktree` — нет).

## 3. Commands

```bash
# самопроверка пака (гейт перед коммитом)
node dsh-loops/scripts/validate-pack.mjs

# установка пака в пресет (идемпотентно, симлинки)
node dsh-loops/scripts/install.mjs --preset addyosmani

# авторская цепочка — стадии-скиллы: /looping-router, /looping-interview, /looping-spec
node dsh-loops/scripts/scaffold.mjs <home>          # после утверждённой спеки (L1 или L2)
node dsh-loops/scripts/verify.mjs <home>            # один тик + бар §2.6

# эксплуатация
node dsh-loops/scripts/ctl.mjs status [--all]
node dsh-loops/scripts/ctl.mjs install <id>
node dsh-loops/scripts/ctl.mjs pause|resume <id>
node dsh-loops/scripts/ctl.mjs remove <id>

# ручной тик (то, что делает cron)
bash ~/loops/<id>/run.sh

# гейты репо, которые обязаны остаться зелёными
npm run validate:registry
```

## 4. Project structure

```
dsh-loops/
├── SPEC.md                       # этот документ
├── PLAN.md                       # ранний план (ревизия — отдельным коммитом)
├── SOURCES.md
├── research-community-inventory.md
├── cobus-templates/              # сырьё: STATE/budget/run-log/чек-лист (read-only, копируется в дом)
├── cobus-docs/
├── humanlayer/
├── skills/
│   └── looping-{router,interview,spec,scaffold,test,accept,ops}/SKILL.md
├── scripts/
│   ├── install.mjs               # пак → пресет (симлинки)
│   ├── scaffold.mjs              # spec + worker.yaml → дом + профиль (+worktree для L2)
│   ├── verify.mjs                # тик + бар §2.6
│   ├── ctl.mjs                   # status/install/pause/resume/remove
│   └── validate-pack.mjs         # самопроверка пака
├── templates/                    # worker.yaml.tpl, run.sh.tpl, profile.patch.yml.tpl, publish.sh.tpl,
│                                 # hooks.json.tpl, verifier-skill.md.tpl, .gitignore.tpl, …
└── references/
    ├── harness-facts.md          # проверенные факты DSH со ссылками на файлы
    ├── adapters.md               # источники/триггеры: v1 + известные будущие
    └── accept-checklist.md       # чек-лист приёмки (cobus + добавки)
```

## 5. Code style

Скрипты — Node `.mjs`, ESM, без внешних зависимостей кроме `yaml` (devDep корня репо), без TypeScript.
Ошибка → сообщение в stderr + exit 1; никаких «тихих» успехов.

```js
// dsh-loops/scripts/ctl.mjs — форма, к которой приводим все скрипты
import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'

export async function readWorker(home) {
  const raw = await readFile(new URL('worker.yaml', pathToFileURL(home + '/')), 'utf8')
  return parse(raw)            // единственный источник истины о воркере
}
```

Скиллы: frontmatter `name` (kebab), `description` (у `looping-router` — широкие ветки входа, у остальных
стадий — узкие, см. §2.7), флага `disable-model-invocation` нет — цепочка model-invoked. Тело — императивные
шаги, каждый с проверяемым критерием завершения; в конце — хвост `Next stage` (§2.7). Английский. Никаких
`hermes`, `automation create`.

## 6. Testing strategy

- **Самопроверка пака** (`validate-pack.mjs`): у каждого `SKILL.md` валидный frontmatter (`name` совпадает
  с каталогом, `description` есть, флага `disable-model-invocation` нет) и хвост `Next stage`, называющий
  точного преемника по карте §2.7 (у `looping-accept` — передача человеку + `looping-ops`); все упомянутые в
  скиллах файлы существуют; в паке нет строк `hermes` и `automation create`; шаблоны рендерятся без
  незаполненных плейсхолдеров.
- **Пробы харнесса** (§9) выполняются один раз, результаты — в `references/harness-facts.md`.
- **Сквозной L1** — пилот `ybg-briefs` (локальный режим, `~/pets/ybg/.loops/ybg-briefs/`): beads-источник,
  sink-файл, cron ежедневно, неделя тиков.
- **Сквозной L2** — пилот на `ybg`: `publish: false`, три зелёных тика, затем публикация; проверяется, что
  main working tree чист, PR ровно один, повторный тик доливает в ту же ветку.
- **Тест обобщённости** — второй воркер в глобальном режиме (источник `git/files`) за ≤ 15 минут без правки
  сгенерированных файлов.
- **Тест выживания кастомизации** — после правки спеки и повторного скаффолда `post-run.sh` на месте.
- **Тест эскалации** — искусственно красный `verify.commands`: три попытки, затем Brief «нужен человек»,
  worktree сохранён, айтем помечен.

## 7. Boundaries

**Always:** гонять `validate-pack.mjs` перед коммитом; вход в цепочку — через `looping-router`; каждый хвост
несёт стоп-условие своего гейта; писать артефакты только в
объявленные пути; EN в скиллах, RU в брифах; проверять уникальность `id` по `~/.dsh/profiles/`; для L2 —
`verify.commands` и worktree обязательны.

**Ask first:** добавление адаптера источника/триггера; добавление восьмого скилла; изменение контракта дома
воркера; правка решений в `PLAN.md`; установка триггера в систему; **включение `publish`**.

**Never:** патчить харнесс (`~/pets/harnesses-ai/...`); добавлять `hermes`/`automation create`; пересекать
гейт цепочки без явного ответа человека; коммитить `worktree/`, `briefs/`, `verdicts/`, `runs/`, `run.log`, `sessions/`, `storages/`;
автоматически ставить триггеры; авто-мерж PR; публикация агентом (публикует только `run.sh` через `publish.sh`);
генерация L3- и effector-воркеров.

## 8. Success criteria

1. `node dsh-loops/scripts/validate-pack.mjs` → exit 0.
2. **L1:** пилот `ybg-briefs` создан стадиями; `verify.mjs` зелёный; cron поставлен человеком; за неделю ≥ 5 тиков,
   каждый — непустой Brief + `runs/<ts>.json` + запись в `loop-run-log.md`.
3. **L2:** пилот на `ybg` проходит три зелёных dry-run тика при `publish: false` (ноль пушей и PR — проверено
   по `git ls-remote`/`gh`), затем включение публикации; после тика существует ровно **один** открытый PR,
   повторный тик доливает в ту же ветку; main working tree репозитория не изменился (сравнение `git status`).
4. Механическая граница подтверждена: попытка записи агента за пределы дома отклоняется (sandbox-маркер в логе),
   попытка `git push`/`gh pr create` из сессии maker'а отклоняется hooks-правилом.
5. `ctl.mjs status --all` находит оба пилота, показывает ветку/PR/worktree; `pause` короткозамыкает тик (exit 0
   без вызова dsh) — проверено живьём.
6. Второй воркер (глобальный режим, `git/files`, L1) создан за ≤ 15 минут без ручной правки сгенерированных файлов.
7. Правка спеки + повторный `scaffold` сохраняет `post-run.sh` и запись в `worker.yaml`.
8. Запрос L3 или effector-воркера получает явный отказ скаффолда.
9. Эскалация работает: красный `verify.commands` → три попытки → Brief «нужен человек», worktree сохранён.

## 9. Open questions / probes

1. ✅ **РЕШЕНО.** Симлинкнутые каталоги скиллов загрузчик видит (`install.mjs` ставит симлинками).
   Не изолировано, обязано ли имя скилла из frontmatter совпадать с именем каталога: принимаем как конвенцию
   пака, проверяет `validate-pack.mjs`.
2. ✅ **РЕШЕНО.** `!!js` в overlay-патче **вычисляется**; `process.cwd()` = cwd процесса — через шим `dsh`
   это чекаут харнесса, при прямой инвокации CLI — дом воркера. `baseUrl`-идиома пресета в overlay не нужна:
   используем `process.cwd()`. `--dump-config` вычисленные значения не печатает.
3. ✅ **РЕШЕНО.** `sandbox-policy`: один `workspaceRoot`; зона записи = `{root, /tmp, tmpdir}`; запись вне —
   отказ (fs: `FS_SANDBOX_DENIED`; bash: отказ ядра); чтение не ограничено; `ask` в headless → fail-closed
   `unavailable` без зависания; `never` → авто-отказ. Множественных корней нет.
4. ✅ **РЕШЕНО.** `session-persistence-jsonl`: `{root (required, без дефолта), compression?: 'zstd'|'none'
   (дефолт zstd)}`; `storage-json`: `{root (required)}`. Замена одного `root` полна; литеральные корни видны
   в `--dump-config`. Полные наборы ключей всех переопределяемых строк — `references/harness-facts.md`.
5. ✅ **РЕШЕНО.** Восемь id: `tool-subagent-control`, `tool-subagent-list-agents`, `tool-subagent`,
   `tool-subagent-fork`, `tool-workflow`, `tool-goal`, `tool-ralph`, `tool-web`. Механизм — флаг строки патча
   `disabled: true` (тот же, что `settings: disabled: true`). Живо: модель видит 13 тулов, отключённых нет.
6. ✅ **РЕШЕНО.** При `includeDefaultRoots: false` воркер видит только свои `customSkillDirs`; дефолты давали
   57 скиллов (пользовательские + bundled). Ничего нужного не теряется — это и даёт воспроизводимость.
7. ✅ **РЕШЕНО.** Плагин `@deepseek-ai/dsh-hooks-claude-code`; строка добавляется в патч **только через
   `insert:`** (иначе молча пропускается); правила — `hooks/hooks.json`, строго JSON (формат Claude Code
   hooks), matcher — имя тулы `bash`, содержимое команды фильтрует deny-скрипт по stdin-пейлоаду; рабочая
   deny-форма — `hookSpecificOutput.permissionDecision: deny` (или exit 2); легаси `{"decision":"deny"}`
   кодек игнорирует. **Deny в headless блокирует bash-команду до исполнения** — §2.11 подтверждена без
   деградации. Битый файл правил = тихая деградация — `validate-pack.mjs` проверяет парсинг JSON.
8. ✅ **РЕШЕНО.** Worktree внутри `.loops/<id>/worktree/` работает; домашний `.gitignore` делает его
   невидимым для `git status -uall` главного репо; `git worktree remove` + `git branch -D` чистые. Fallback
   в `~/loops/.worktrees` не нужен.
9. ✅ **РЕШЕНО (информационно).** Сеть из sandbox доступна (`curl` → 200): ограничение песочницы файловое.
   Публикация вынесена из агента по политике и hooks, не из-за отсутствия сети. Cron-риск снят: `gh`/`node`
   вне голого PATH (`run.sh` выставляет PATH явно), keyring-аутентификация `gh` и `git push` работает под
   `env -i`; финальное подтверждение — первый реальный тик (Checkpoint E), fallback — PAT в `.env` дома
   или launchd.
10. ✅ **РЕШЕНО.** Дампы с `DSH_TOOLS_MODE=ptc DSH_PERMISSION_MODE=danger-full-access` и без них идентичны —
    env на композицию не влияет. `DSH_TOOLS_MODE` в коде чекаута не существует вовсе; `DSH_PERMISSION_MODE`
    читает только subagent-acp (для дочерних процессов). **Фальсификация в этой пробе:** живой boot с парой
    `workspace-write + never` падает на `permission-presets` («composed sandbox and approval defaults match no
    preset») — патч воркера обязан переопределять строку `permission` (см. §2.5). Ещё факт: `--dump-config`
    сервисы не конструирует, поэтому живой boot обязателен как проверка.
11. ✅ **РЕШЕНО.** При `tools.mode: native` `run_code` не виден модели, хотя headless-бандл монтирует
    code-runtime (живой список — 13 тулов, без `run_code`). Из оставшихся: `exit_plan_mode` — отключаем
    (строка `plan-mode`, решение владельца 2026-09-14), `job_*` — оставлены (решение владельца); см. §2.5.
12. ✅ **РЕШЕНО.** Модель пинится только через `agent-default-model` (пары «маршрут + id»); **`settings.yaml`
    перебивает любую композицию и `--patch`**, поэтому воркерский патч обязан содержать `settings: disabled: true`.
    Ни флага, ни env для выбора модели не существует. Подробности — `references/harness-facts.md`.
13. ✅ **РЕШЕНО.** Побочные эффекты `settings: disabled: true`: креды остаются (строка `credentials`
    отдельная, каталог резолвит их через `ctx.credentials`) — живой тик Task 9 (maker zai) и живой
    верификатор Task 15 (zai/glm-5.3, свой `profile.verify.patch.yml` поверх патча maker'а) прошли
    под запечатанным settings; pi-ai-профиль, переписанный в патч, работает (`llm-pi-ai` регистрирует
    маршрут — dump-конфиг + завершённые сессии). Никакие иные settings-неймспейсы воркеру не
    понадобились. Cron-окружение для кредов — как всегда, финально закрывает первый реальный тик
    (Checkpoint E, fallback — PAT/launchd).

## 10. Out of scope (v1)

Hermes; DSH-automations; публикация пака; адаптеры JIRA и MatterMost; **L3 (риск-режим)**;
**L2-effector** (внешние побочки: пост/комментарий/лейбл) до появления sink-адаптеров; sink-адаптеры кроме файла;
межворкерный chaining; публикация артефактов наружу; патчи харнесса; автоматическая установка триггеров;
авто-мерж PR; контейнерная/VM-изоляция (в DSH её нет как режима).

## 11. Проверенные факты харнесса (основание решений)

| Факт | Источник |
|---|---|
| Профиль резолвится только в `$DSH_HOME/profiles/<name>`; `DSH_PROFILES_DIR`/конфига/флага нет | `packages/boot/app-boot/src/profile.ts:95-102`, `apps/cli/src/profile-boot.ts:189` |
| Симлинк профиля наружу ломает peer-резолюцию (`ERR_MODULE_NOT_FOUND` на `@deepseek-ai/dsh-session`) | проверено экспериментом; Node ESM realpath |
| `headless` — штатный шаблон профиля (bundles `dsh-base` + `dsh-headless`) | `packages/boot/app-boot/src/profile.ts:105-126` |
| Выбор агентского пресета — per-session, не CLI-флаг и не env | `packages/api/session-controller/src/commands.ts:108`, `packages/preset/agent-presets/src/index.ts:243-257` |
| Патч **заменяет config строки целиком**; `insert:` нужен только для новых строк | `vendor/include/src/index.ts:121-124` |
| `--patch <path>` применяется после слоя профиля (repeatable) | `apps/cli/src/args.ts:147` |
| Шим `dsh` делает `cd $DSH_REPO` перед запуском; headless берёт cwd сессии из `process.cwd()`, поля cwd в его Config нет | `~/.local/bin/dsh`, `packages/bundle/headless/src/index.ts:39-40,187` |
| `!!js` в overlay-патче вычисляется; `--dump-config` вычисленные значения не печатает | проба №2, `references/harness-facts.md` |
| Симлинкнутые каталоги скиллов обнаруживаются; `customSkillDirs` добавляются независимо от `includeDefaultRoots` | проба №1/№6, `packages/skill/skill-filesystem/src/index.ts:250-258` |
| Модель выбирается **только** строкой `agent-default-model` (`provider` + `model`); headless читает её один раз и пинит на весь прогон | `packages/bundle/headless/src/index.ts:180,188,190-191`, `packages/core/agent-default-model/src/index.ts:41-46` |
| `settings.yaml` **перебивает** композицию и `--patch` (settings регистрируется как `base`-слой, пользовательский документ — поверх) | `packages/settings/settings/src/index.ts:479-483,748`, `packages/core/agent-default-model/tests/agent-default-model.spec.ts:44-57` |
| Ни флага, ни env для выбора модели нет; `settings: disabled: true` убирает пользовательский слой | `apps/cli/src/args.ts:145-149`, `packages/bundle/headless/src/startup.ts:31-56`, `packages/settings/settings/src/index.ts:484-495` |
| `sandbox-policy`: ровно `mode` + `workspaceRoot`; корень берётся из cwd сессии | `packages/sandbox/sandbox-policy/src/index.ts:111-116,167` |
| `workspace-write` = `{workspaceRoot, /tmp, tmpdir}`; запись вне — отказ (fs + ядро) | `packages/sandbox/sandbox/src/roots.ts:52-55`, `packages/fs/fs-sandbox/src/index.ts:122-144` |
| Чтение не ограничено ни в одном режиме | `packages/fs/fs-sandbox/src/index.ts:1-8` |
| `approval`: `never` → авто-отказ; `ask` + нет ответчика → `unavailable`, без зависания | `packages/interaction/user-approval/src/index.ts:260-285` |
| `code-runtime` (PTC) не изолирован: `import('node:fs')` доступен | `packages/code-runtime/code-runtime-worker-thread/src/index.ts:1-7` |
| Per-command гейт существует только как `tools/pre-execute` (hooks); в base/headless не смонтирован | `packages/core/tools/src/index.ts:135-144`, `packages/hooks/hooks-claude-code/src/index.ts:237-242` |
| `tools` row: только `mode` + `maxParallelSubCalls`; allow/deny списков нет | `packages/core/tools/src/index.ts:643-667` |
| Сессии и storages — конфиг-поля (`root`), переопределяемы патчем | `packages/bundle/base/cordis.patch.yml:110-113, 148-151` |
| Headless: ответ только в stdout, exit 0 только при `completed`, `--workdir` не существует | `packages/bundle/headless/src/index.ts:187,208,212` |
| Скиллы пресета видны через mount `skill-filesystem` с `customSkillDirs` | `~/.dsh/.agent-presets/addyosmani/agent.cordis.yml:268-288`, `packages/skill/skill-filesystem/src/index.ts:49-89` |
| `permission-presets` падает на boot, если дефолты sandbox+approval не совпадают ни с одним пресетом; воркерский патч обязан нести строку `permission` со своей таблицей + `defaultPreset` | проба №10 (живой boot), `packages/interaction/permission-presets/src/index.ts:193-196` |
| `--dump-config` композитит дерево, но **не конструирует сервисы** — ошибки сервисов видит только живой boot | проба №10, `references/harness-facts.md` |
| `DSH_TOOLS_MODE` в коде чекаута не существует; `DSH_PERMISSION_MODE` читает только subagent-acp (дочерние процессы) | проба №10, `packages/subagent/subagent-acp/src/run.ts:49` |
| `disabled: true` — общий флаг строки патча; восемь выключаемых id перечислены в §9 №5 | `vendor/include/src/index.ts:151`, проба №5 |
| Полные наборы ключей строк sessions/storages/tools/approval/sandbox/skills/permission/hooks — в `references/harness-facts.md` (Task 2) | проба №4 |
| Новая строка патча добавляется **только** через `insert:`; строка с неизвестным id без `insert:` молча пропускается | проба №7, `vendor/include/src/index.ts` |
| `hooks-claude-code`: правила — строго JSON (CC-формат); deny блокирует bash в headless до исполнения; битый файл правил = тихая деградация | проба №7, `packages/hooks/hooks-claude-code/src/index.ts:103-115` |
| Вложенный worktree (`<repo>/.loops/<id>/worktree/`) работает; домашний `.gitignore` прячет его из `git status -uall`; `git worktree remove` чистый | проба №8 |
| Сеть из sandbox доступна (ограничение песочницы файловое) | проба №9 |
| `gh` и `node` вне голого cron-PATH; keyring-аутентификация `gh` и `git push` (osxkeychain) работает под `env -i` | проба cron-риска (Task 3) |
