# Контракт дома и схема `worker.yaml` (v1)

Формализация §2.2–§2.5 спеки. Источник истины о воркере — `worker.yaml` в его доме; реестра нет
(список воркеров — производное представление, §2.1). Ключи строк патча сверены с чекаутом харнесса
`0.1.5-rc.2` (`packages/bundle/base/cordis.patch.yml` + Config-схемы плагинов; полная таблица —
`references/harness-facts.md`, Task 2, проба №4).

## Рендер шаблонов

- Плейсхолдеры — `{{snake_case}}`; после рендера в файле не остаётся ни одного `{{`
  (проверяется протоколом Task 4 и далее `validate-pack.mjs`, Task 5).
- Подстановка — простая замена всех вхождений; условной логики в шаблонах нет: L1- и L2-наборы
  файлов разные, поэтому «L1 не получает L2-полей и L2-файлов» обеспечивается самим набором шаблонов.
- L1-набор: `templates/worker.yaml.tpl`, `templates/profile.patch.yml.tpl`,
  `templates/run.sh.tpl`, `templates/gitignore.tpl` — базовые четыре; Task 9 добавил
  `templates/maker-skill.md.tpl` (скилл maker'а в доме) и
  `templates/provider-row.llm-pi-ai.yml.tpl` (строка pi-ai-маршрута, добавляется в патч,
  когда maker едет по pi-ai маршруту).
- L2-шаблоны (Task 15): `profile.verify.patch.yml.tpl` (дельта-патч верификатора), `run.sh.l2.tpl`
  (цикл maker → verifier × попыток), `maker-skill.l2.md.tpl` (пишущий скилл maker'а), 
  `verifier-skill.md.tpl` (скилл чекера → `skills/<id>-verifier/`). Провайдерская строка pi-ai для
  верификатора — тот же `provider-row.llm-pi-ai.yml.tpl`, скаффолд подставляет маршрут верификатора
  в слот (условность живёт в скаффолде, не в шаблоне). Task 16 добавил: `hooks.json.tpl` + `deny-push.js.tpl` (рендер в `hooks/`) + `hooks-row.yml.tpl`
  (insert-строка `hooks-claude-code` дописывается в патч maker'а только для L2; верификатор
  наследует её — его вызов несёт оба патча). Остальное — Task 17 (`publish.sh.tpl`). Task 14 открыл L2-путь: worktree
  (раздел ниже), конверт `run.sh` несёт `{{autonomy}}`. Task 22 добавил `launchd.plist.tpl`: при
  `trigger.type: launchd` рендерится `com.looping.<id>.plist` в дом (метка, `StartCalendarInterval`
  из `HH:MM`, абсолютный `run.sh`, логи → `run.log`); копия в доме — референс, установку
  (cp + `launchctl load`) делает человек.
- **Коммиты — привилегия run.sh** (находка Task 16, живьём): метаданные worktree лежат в
  `.git/worktrees/…` основного репо, вне `workspaceRoot` дома — `git commit` из агентной сессии
  отклоняется песочницей (`index.lock` не создаётся). Пуш — hooks-deny. Скаффолд-оркестратор
  (вне sandbox) коммитит при pass и единственный имеет право пуша (Task 17).
- `!!js`-идиомы (`process.cwd() + '…'`) вычисляются overlay-парсером и делают патч машинонезависимым;
  работают только при прямой инвокации CLI (§2.4). Живая проверка композиции — тик Task 9.

## Поля `worker.yaml` (общие для L1 и L2)

| Поле | Тип | Обяз. | Дефолт | Комментарий |
|---|---|---|---|---|
| `id` | string, `^[a-z][a-z0-9-]*$` | да | — | Глобально уникален = имя dsh-профиля; дефолт локального — `<repo>-<name>`; занятость проверяется по `~/.dsh/profiles/` |
| `mode` | enum `global`\|`local` | да | — | `global` → `~/loops/<id>/`; `local` → `<repo>/.loops/<id>/` |
| `autonomy` | enum `L1`\|`L2` | да | — | Генератор: `L3` и `L2-effector` — явный отказ (§2.1) |
| `dshRepo` | string (абс. путь) | нет | дефолт шима `~/pets/harnesses-ai/ya-ow/deepseek-harness` | Машиносвязка (§2.3): путь к чекауту харнесса для прямой инвокации CLI. Пишется при скаффолде/`looping-ops install`; env `DSH_REPO` перебивает его в рантайме тика |
| `source` | object | да | — | Источник работы |
| `source.type` | enum `beads`\|`git/files` | да | — | Отказ: `jira`, `mattermost` (§2.1) |
| `source.config` | object | да | `{}` | Структура — адаптера; v1: `repo` (абс. путь к целевому репозиторию/базе beads) |
| `trigger` | object | да | — | Триггер |
| `trigger.type` | enum `cron`\|`launchd` | да | — | Отказ: beads-событие, GH Actions (§2.1) |
| `trigger.spec` | string | да | — | Формат зависит от типа: **cron** — cron-выражение с маркером `# looping:<id>`; **launchd** — ежедневное время `HH:MM` (рендерится в `StartCalendarInterval` plist'а `com.looping.<id>`, скаффолд валидирует 00:00–23:59). Ставит и снимает человек, не станок. Семантика: cron теряет окно при выключенной/спящей машине; launchd навёрстывает один раз при пробуждении (man launchd.plist) |
| `sink` | object | да | — | Куда адресован человеческий выход |
| `sink.type` | enum `file` | да | `file` | v1 — только файл |
| `sink.paths` | string[] | да | `["briefs/"]` | Пути Brief-файлов |
| `artifacts` | array of `{name, path, format, required}` | да | — | Минимум один для L1 (`brief`); бар §2.6 требует, чтобы все `required` артефакты обновились за тик |
| `models` | object | да | — | Пары «маршрут провайдера + id модели»; дефолты — таблица ниже |
| `models.maker` | `{provider, model}` | да | по автономии (таблица ниже) | Единственный селектор модели — строка `agent-default-model` в патче |
| `budget` | object | да | — | Счётчик+kill-switch (spine-файл `loop-budget.md`, cobus) |
| `budget.ticksPerDay` | int ≥ 1 | да | `2` | Потолок тиков в сутки — защита от двойных срабатываний триггера |
| `budget.dailyCap` | int ≥ 0 | да | `100000` | Потолок токенов/сутки (оценка из `tokens_estimate` run-log'а); связь с моделями — чек-лист приёмки (§2.7) |
| `status` | enum `draft`\|`scaffolded`\|`tested`\|`accepted` | да | `draft` | `accepted` пишет `looping-accept`; загрузочным в v1 является только `accepted` |
| `paused` | bool | да | `false` | `run.sh` короткозамыкает тик (exit 0 без вызова dsh); история триггера цела |
| `createdAt` | string, ISO 8601 | да | — | Время создания воркера стадией `looping-spec` |

## Поля L2-only (отсутствуют в L1-рендере)

| Поле | Тип | Обяз. для L2 | Дефолт | Комментарий |
|---|---|---|---|---|
| `verify` | object | да | — | Объективный сигнал обязателен (§2.10) |
| `verify.commands` | string[] (≥ 1) | да | — | Прогоняются верификатором в worktree; без них скаффолд отказывает |
| `isolation` | object | да | — | — |
| `isolation.mode` | enum `worktree` | да | — | v1 — только `worktree`; скаффолд отказывает без него |
| `isolation.baseBranch` | string | да | — | Базовая ветка целевого репо (обычно `main`); пуш в неё запрещён |
| `publish` | bool | нет | `false` | Старт всегда `false` (три зелёных тика до включения); включение = смена автономии → повторный тест и приёмка (§2.7) |
| `retries` | int ≥ 1 | нет | `3` | Попыток (maker+verifier = одна) на айтем за тик; после исчерпания — эскалация (§2.4) |
| `models.verifier` | `{provider, model}` | нет | `zai` / `glm-5.3` | Другая семья моделей, чем у maker'а (§2.10) |

## Дефолты моделей (подтверждены владельцем, §2.5)

| Роль | Маршрут / модель |
|---|---|
| L1 maker (брифы, триаж) | `deepseek-official` / `deepseek-v4-flash` |
| L2 maker (правка кода) | `deepseek-official` / `deepseek-v4-pro` |
| L2 verifier | `zai` / `glm-5.3` |

## Allowlist записи тика (бар §2.6)

Разрешённые записи воркера за тик = `sink.paths` ∪ spine-файлы дома (`STATE.md`, `loop-run-log.md`,
`loop-budget.md`, `loop-constraints.md`) ∪ `runs/` ∪ `run.log` ∪ (L2) `verdicts/` и `worktree/`.
Spine — константа контракта дома, а не конфиг воркера: его нельзя «отменить» через `sink.paths`.
Проверяет `verify.mjs` (Task 10): запись вне объединения = красный тик.

## Worktree (L2; Task 14)

- Скаффолд создаёт worktree **до рендеров** (отказ не оставляет полурихотованный дом):
  `git -C <source.config.repo> worktree add -B looping/<id> <home>/worktree <isolation.baseBranch>` (§2.9).
- Идемпотентность: зарегистрированный worktree → skip («left untouched»), ветка **не сбрасывается** —
  в ней улики эскалации (§2.4); `-B` выполняется только при создании. Каталог есть, но не
  зарегистрирован → отказ с командой восстановления (`git worktree remove --force`).
- Отказы L2 до любой записи: нет `verify.commands` (§2.10), `isolation.mode ≠ worktree`, нет
  `isolation.baseBranch` (§2.9), целевое репо не существует.
- L1: worktree не создаётся, `.gitignore` дома не трогается вовсе (его рендерит стадия spec;
  строка `worktree/` в общем шаблоне для L1 безвредна — каталога нет).
- Регистрация сверяется по real path (`realpath(<home>)`): git регистрирует физические пути,
  а tmp-каталоги macOS лежат за симлинком `/var` → `/private/var`.

## Верификатор (L2; Task 15)

- **`profile.verify.patch.yml` — дельта, не копия**: подаётся вторым `--patch` после патча maker'а
  (`--patch profile.patch.yml --patch profile.verify.patch.yml`), поздние строки побеждают поключево.
  Ряды: `agent-default-model` (пара `models.verifier`, дефолт `zai`/`glm-5.3`), `tool-fs:
  disabled: true` (структурные файловые тулы выключены — чекер читает bash'ем и пишет вердикт bash'ем
  внутрь корня песочницы), `llm-pi-ai` (регистрация маршрута верификатора при pi-ai). Остальное
  (песочница, sealed settings, permission, корни) наследуется от патча maker'а.
- **Вердикт — файл, не stdout**: `verdicts/<ts>-<n>.json`, пишет сам верификатор через bash.
  `run.sh` удаляет файл до вызова, выдаёт верификатору одноразовый **nonce** и принимает вердикт
  только структурным `JSON.parse` с проверкой nonce (подделка/обрыв/grep-спуф «pass» невозможны).
  Валиден только при exit 0 верификатора.
- **Попытки**: пара maker+verifier = одна попытка; `retries` (дефолт 3) = потолок попыток за тик.
  **Infra-abort ≠ неудача**: упавший вызов верификатора или нечитаемый вердикт останавливает тик
  (exit 1, `infraAbort` в конверте) без ретраев и без карантина — транзиентный сбой не вина айтема.
- **Эскалация** (все попытки красны): JSON-строка `needs-human` в `loop-run-log.md`, строка
  `QUARANTINED <item>` в `STATE.md` (item — из последнего вердикта; maker-скилл скипает
  карантинные айтемы), «НУЖЕН ЧЕЛОВЕК» в шапке последнего Brief, **worktree не трогается**.
- **Коммит при pass**: работа фиксируется локальным коммитом в worktree (пуш — только Task 17,
  вне агента), sha пишется в `runs/verified-base` — база диффа для следующей верификации
  (каждый вердикт судит дельту ровно одного айтема). Публикации при `publish: false` нет; при
  `publish: true` до Task 17 — честная запись в run.log, ничего не пушится.
- **Одновременность**: `runs/.lock` (mkdir-атомик, протухание 6ч) — второй тик выходит 0 молча.
- **Пуш-запрет**: механический deny (hooks) — Task 16; в Task 15 «не может публиковать» =
  у верификатора нет `tool-fs`, в тике нет пути публикации, скилл запрещает пуш процедурно.
- Скаффолд WARN'ит, когда maker и verifier на одной семье провайдера (§2.10 — слепые пятна).

## Публикация (L2; Task 17)

- **`bin/publish.sh`** — единственный путь публикации; вызывает его `run.sh` ПОСЛЕ nonce-валидного
  pass и только при `publish: true` (§2.11), вне агентных сессий. Агент не может ни пушить
  (hooks-deny), ни коммитить (git-метаданные вне песочницы — находка Task 16).
- Отказы (exit 1, причина в stderr → run.log): publish не включён; вердикт-файла нет / не pass /
  nonce не тот / item пуст; `--force|--force-with-lease|-f` (скан аргументов до всего); лишние
  аргументы; незакоммиченные изменения в worktree; «нечего публиковать» (HEAD уже на
  `origin/looping/<id>`); ветка публикации совпала с baseBranch (структурная защита).
- **AYCE**: открытый PR один на воркера — `gh pr list --head looping/<id> --state open`; PR есть →
  долив (пуш уже обновил ветку), PR нет → `gh pr create` с заголовком `looping/<id>: <item> (tick
  <ts>)` и телом: item, путь Brief, тик, вердикт, первые 2КБ Brief'а. Авто-мержа нет.
- Seams: `GH_BIN` (дефолт `gh`) и `NODE_BIN` — машиносвязка/тесты, как `DSH_REPO`.
- Результат — `runs/.publish-<ts>` (JSON: branch, pr, created, item, ts, brief) → поле `publish`
  конверта; отказ → `{"error": "..."}` + exit 1 тика (изменение осталось закоммиченным в worktree).
- **No-op тик** (находка живого прогона): если после maker'а worktree не изменился относительно
  последней верифицированной точки (`runs/verified-base` ∥ baseBranch) — верификатор не зовётся,
  попытка пишется как `noop`, тик выходит 0 с `noOpTick: true` (честный budget-stop / пустой
  фронттир — не неудача и не объект верификации).

## Тест-бар L2 (Task 18)

`verify.mjs` поверх пяти L1-условий добавляет четыре (§2.6), каждое с evidence:

1. **Вердикт pass** — из конверта (попытки/эскалация/infra); no-op тик помечается отдельной
   зелёной строкой («нечего проверять по построению»).
2. **verify.commands зелёные** — по evidence-таблице вердикт-файла ( nonce-валидация произошла
   в тике; бар перечитывает файл и требует все `exitCode: 0`).
3. **Main tree целевого репо не изменился** — `run.sh` пишет базлайн `runs/.maintree-before-<ts>`
   до цикла; бар диффит с текущим `git status --porcelain -uall`, **исключая строки самого дома**
   (local-режим кладёт дом внутрь репо; записи тика у себя дома — не нарушение границы §2.9).
   Нет базлайна = RED (заставляет свежий полный verify вместо тихого пропуска).
   **Свойство строгости:** критерий ловит ЛЮБУЮ запись в main tree за окно тика, включая
   параллельные правки владельца в живом репо — fail-closed; на активном репо возможен ложный
   красный, лечится повторным verify в тихое окно.
4. **Публикационный гейт** — `publish: false`: ветки нет на origin (`git ls-remote`) И ноль открытых
   PR (`gh pr list --state open --head`, seam `GH_BIN`); `publish: true`: ветка на origin И ровно
   один открытый PR. `gh` недоступен = RED (fail-closed), не пропуск.

Allowlist записи тика для L2 расширяется корнями `verdicts/` и `worktree/` (§2.2). Операционное
правило: не ре-скаффолдить дом между тиком и verify — mtime-окно тика накроет рендер скаффолда и
бар честно краснеет на «stray writes» (машиноавторские файлы неотличимы от переписанных тиком).

## Строки `profile.patch.yml` (L1-рендер)

Замена config строки **целиком** — каждая переопределяемая строка переписывает свои
behavior-bearing ключи. Полные наборы ключей — из Config-схем плагинов (проба №4), id строк — из
`packages/bundle/base/cordis.patch.yml` (сверено по чекауту `0.1.5-rc.2`).

| Строка | Ключи в шаблоне | Значение |
|---|---|---|
| `tools` | `mode`, `maxParallelSubCalls` | `native`, `10` — PTC не изолирован, в native `run_code` модели не виден (проба №11) |
| `approval` | `policy` | `never` — детерминированный отказ вместо `ask`→`unavailable` |
| `sandbox-policy` | `mode`, `workspaceRoot` | `workspace-write`, `!!js process.cwd()` — зона записи = дом (при прямой инвокации, §2.4) |
| `permission` | `presets`, `defaultPreset` | своя таблица (один пресет `looping`: `workspace-write` + `never`) + `defaultPreset: looping`; без строки boot падает (проба №10); базовые три пресета сознательно не переносятся |
| `skill-filesystem` | `providerName`, `includeDefaultRoots`, `customSkillDirs` | `filesystem`, `false`, `[!!js process.cwd() + '/skills']` — воркер видит только свои процедуры (проба №6) |
| `session-persistence-jsonl` | `root`, `compression` | `!!js process.cwd() + '/sessions'`, `zstd` (дефолт, рестейтнут явно) |
| `storage-json` | `root` | `!!js process.cwd() + '/storages'` |
| `settings` | — (`disabled: true`) | герметизация: иначе пользовательский `settings.yaml` перебивает патч и пиннинг модели молча игнорируется (проба №12) |
| `agent-default-model` | `provider`, `model` | пара из `worker.yaml.models.maker`; другого селектора модели не существует |
| `llm-pi-ai` (только при maker на pi-ai маршруте) | `providers.<route>.reasoning` | регистрирует маршрут в композиции (`settings: disabled` запечатал пользовательский слой) + пиннинг `low`; детали — раздел ниже |
| `tool-subagent-control`, `tool-subagent-list-agents`, `tool-subagent`, `tool-subagent-fork`, `tool-workflow`, `tool-goal`, `tool-ralph`, `tool-web` | — (`disabled: true`) | воркер — не оркестратор (проба №5) |
| `plan-mode` | — (`disabled: true`) | убирает тул `exit_plan_mode` (решение владельца 2026-09-14); `job_*` (строка `tool-jobs`) оставлены |

Не рестейтнуты сознательно:

- машинно-резолвящиеся ключи `skill-filesystem` (`dshHome`, `agentsHome`, `bundledSkillDir`, `watch*`)
  — их schema-дефолты равны base-поведению (base-строка без config), а литеральные пути сломали бы
  переносимость патча между машинами;
- провайдерские строки `llm-*` — см. отдельный раздел «Строка `llm-pi-ai` в L1-рендере»
  ниже: решение Task 9 заменило «не пинним ничего» на явную строку pi-ai-маршрута
  с `reasoning: low` для maker'а на pi-ai;
- `system-prompt` — роль живёт в воркерском скилле (§2.5).

## Строка `llm-pi-ai` в L1-рендере (решение Task 9, проба по чекауту)

Когда `models.maker.provider` — pi-ai маршрут (v1: `zai`), патч обязан нести строку
`llm-pi-ai` с маршрутом: `settings: disabled` запечатывает пользовательский слой, и без
строки маршрут не регистрируется — `agent-default-model` указывает в пустоту. Рендер:
`provider-row.llm-pi-ai.yml.tpl` → `providers: {zai: {reasoning: low}}`.

- Полный набор ключей профиля строки — `packages/llm/llm-pi-ai/src/config.ts` (чекаут):
  `apiKeyEnv`, `displayName`, `api`, `baseURL`, `models`, `modelOverrides`, `compat`,
  `defaultContextWindow/MaxTokens/Input`, `headers`, **`reasoning`** (уровень размышлений
  pi-ai; не путать с `reasoningEfforts` — каталожное поле модели), `thinkingBudgets`,
  `cacheRetention`, `transport`, `timeoutMs`, `websocketConnectTimeoutMs`,
  `streamIdleTimeoutMs`, `maxRequestImageBytes`, `requestImagePixelBudget/MaxBytes`,
  `retryPolicy`.
- `zai` — **каталогный** маршрут: профиль в живом `settings.yaml` задаёт только `models`
  (кастомизация), без `apiKeyEnv`/`baseURL`/`api`; креды резолвит каталог через
  `ctx.credentials`. Пустой профиль = каталог как есть.
- Пиннинг `reasoning: low`: уровень валиден для zai-семейства (low/high/max у flash,
  `off` отсутствует); маршрут без уровня `low` обязан убрать пиннинг при рендере.
  Для L1-брифов `low` достаточно и дёшево.
- Креды zai под cron-окружением: живой тик `env -i` прошёл (Task 9), финальное
  подтверждение — первый реальный cron-тик (Checkpoint E), как и в пробе №13.

## Карта плейсхолдеров (для скаффолда, Task 9)

| Плейсхолдер | Источник значения | Дефолт |
|---|---|---|
| `{{id}}`, `{{mode}}`, `{{autonomy}}`, `{{source_type}}`, `{{source_repo}}`, `{{trigger_type}}`, `{{trigger_spec}}`, `{{maker_provider}}`, `{{maker_model}}`, `{{verifier_provider}}`, `{{verifier_model}}`, `{{retries}}`, `{{isolation_base_branch}}`, `{{budget_ticks_per_day}}`, `{{budget_daily_cap}}`, `{{created_at}}` | поля `worker.yaml` (verifier/retries/isolation — с дефолтами `zai`/`glm-5.3`/`3`/`main`) | см. таблицы выше |
| `{{dsh_repo}}` | `worker.yaml.dshRepo` ∥ env `DSH_REPO` ∥ дефолт шима | `~/pets/harnesses-ai/ya-ow/deepseek-harness` |
| `{{path}}` | машиносвязка (install) | `$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin` (раскрывается в рантайме bash) |
| `{{home_abs}}`, `{{trigger_hour}}`, `{{trigger_minute}}` | launchd-plist (Task 22): абсолютный путь дома и время из `trigger.spec` HH:MM | — |
| `{{directive}}` | директива L1-тика: назвать скилл maker'а, потребовать обновить `STATE.md` и `loop-run-log.md` (§2.4) | — |
| `{{maker_directive_l2}}`, `{{verifier_directive}}` | директивы L2-тика (L2-шаблоны): picker/verifier роли, worktree, вердикт-файл; `ts`/`attempt`/`nonce`/`diff-base` дописывает run.sh в рантайме | — |

## Файлы дома, не входящие в Task 4

`spec.md`, `notes.md` (стадии interview/spec), `skills/<id>/SKILL.md` + spine из cobus-шаблонов и
`post-run.sh`-заглушка (Task 9), `worktree/` (Task 14), L2-файлы верификатора/публикации (Task 15–17).
Коммитится/игнорируется — по списку §2.2; `.gitignore` дома (шаблон `gitignore.tpl`) — ровно семь строк
игнора из §2.2, рендерит его стадия spec.
