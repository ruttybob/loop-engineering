# Harness facts — проверенные факты DSH, на которые опирается станок

Каждая запись: вопрос → метод → результат → следствие для дизайна. Обновляется по мере проб (SPEC §9).
Пробы выполнены 2026-09-14 на чекауте `0.1.5-rc.2` (`~/pets/harnesses-ai/ya-ow/deepseek-harness`).
Временные артефакты проб (`/tmp/looping-probe`, профиль `probe-skills`) удалены после прогонов.

---

## Task 1: профиль и скиллы (пробы №1, №2, №6)

### Главная находка: шим `dsh` подменяет рабочий каталог воркера

**Вопрос.** Если `run.sh` делает `cd <home>` и вызывает `dsh`, чему равен cwd сессии — и, значит,
`workspaceRoot` песочницы?

**Метод.** Чтение `~/.local/bin/dsh`; проба с `!!js`-выражением, записывающим свой `process.cwd()`
в файл (`/tmp/looping-probe/js-ran.txt`); запуск headless с просьбой выполнить `pwd`.

**Результат.**
- `~/.local/bin/dsh` — это 20-строчный `/bin/sh`-скрипт: `REPO="${DSH_REPO:-$HOME/pets/harnesses-ai/ya-ow/deepseek-harness}"`,
  затем `cd "$REPO"` и `exec "$PNPM" dsh "$@"`. Скрипт пакета — `node --import tsx/esm apps/cli/src/bin.ts`
  (относительный путь ⇒ требует cwd = чекаут).
- `@deepseek-ai/dsh-headless` жёстко пишет `meta: { cwd: process.cwd() }`
  (`packages/bundle/headless/src/index.ts:187`), а его `Config` — только `{ task }` (`:39-40`):
  ни флага, ни поля для cwd нет. `startup.ts` разбирает лишь позиционный `task`.
- Проба-маркер при запуске через шим записала `cwd=/Users/sergeykostrov/pets/harnesses-ai/ya-ow/deepseek-harness`,
  хотя shell перед этим сделал `cd /tmp/looping-probe`.

**Следствие.** Запуск через шим **непригоден для воркера**: session cwd = чекаут харнесса, а `sandbox-policy`
берёт корень из session cwd (`sandbox-policy/src/index.ts:167`) — воркер получил бы право писать в чекаут
харнесса и **не смог бы** записать Brief в собственный дом. `customSkillDirs`, корни `sessions`/`storages`
и корень проекта тоже уехали бы в чекаут.

**Рабочая инвокация (проверена пробой G).** `run.sh` обязан запускать CLI напрямую, минуя шим:

```bash
cd <home>
"$DSH_REPO/node_modules/.bin/tsx" "$DSH_REPO/apps/cli/src/bin.ts" \
  --profile <id> --patch "$PWD/profile.patch.yml" "<директива тика>"
```

где `DSH_REPO` — путь к чекауту (часть машиносвязки, пишется при `looping-ops install`).
Проверена и альтернативная форма: `node --import "$DSH_REPO/node_modules/tsx/dist/loader.mjs" "$DSH_REPO/apps/cli/src/bin.ts" …`.

---

### Проба №1 — видны ли симлинкнутые каталоги скиллов

**Метод.** Каталог `skills2/` с реальным скиллом (`probe-real-skill/`) и симлинком на каталог
(`probe-linked-skill -> /tmp/looping-probe/target2`); патч `skill-filesystem` с одним `customSkillDirs`
(абсолютный путь); headless с просьбой перечислить видимые скиллы и загрузить оба по имени.

**Результат.** `SKILLS=probe-linked-skill, probe-real-skill`; `probe-real-skill=REALOK`,
`probe-linked-skill=LINKEDOK`. Симлинк на каталог скилла виден загрузчику наравне с реальным каталогом.

**Следствие.** `install.mjs` может ставить скиллы пака в пресет **симлинками** — источник истины остаётся
в репозитории, копирование (и его дрейф) не нужны. Fallback не требуется.

**Не изолировано.** Обязано ли имя скилла из frontmatter совпадать с именем каталога: во всех успешных пробах
они совпадали. Принимаем это как конвенцию пака и проверяем в `validate-pack.mjs` (Task 5).

---

### Проба №2 — вычисляется ли `!!js` в overlay-патче и от какого каталога

**Метод.** Три патча с `customSkillDirs`: (а) `!!js process.cwd() + '/skills'`, (б) идиома пресета
`!!js "…new URL('skills/', baseUrl)"`, (в) литеральный абсолютный путь. Плюс маркер-выражение, пишущее
`process.cwd()` в файл. Затем повторили (а) при прямой инвокации CLI.

**Результат.**
- `!!js` **вычисляется** в overlay-патче (`--patch`), а не игнорируется.
- (а) и (б) дали пустой список скиллов, потому что `process.cwd()` в момент композиции = каталог чекаута
  (см. находку выше). (в) дал оба скилла.
- При прямой инвокации CLI из `/tmp/looping-probe` тот же патч (а) дал `SKILLS=probe-linked-skill, probe-real-skill`.
- `dsh --dump-config` **не вычисляет** `!!js`: печатает выражение как есть (`- !!js process.cwd() + '/skills2'`).
  Литеральные значения в конфиге он показывает нормально.

**Следствие.** Идиом `!!js process.cwd() + '/skills'` в `profile.patch.yml` **корректен и переносим между
машинами** (в отличие от абсолютных путей) — но только при прямой инвокации CLI. Проверять пиннинги
через `--dump-config` можно лишь для литералов; вычисленные значения проверяются живым прогоном.

---

### Проба №6 — что теряется при `includeDefaultRoots: false`

**Метод.** Headless-прогон без патча скиллов (дефолты) и с `includeDefaultRoots: false` + один
`customSkillDirs`.

**Результат.** С дефолтами модель видела **57 скиллов** (пользовательские `~/.dsh/skills`, `~/.agents/skills`
и bundled: `tdd`, `research`, `loop-triage`, `design-control-loop`, `code-review`, …). С
`includeDefaultRoots: false` виден **ровно один корень** — наш `customSkillDirs` (два пробных скилла).
Исходник подтверждает структуру: пользовательские и проектные корни добавляются под `if (includeDefaultRoots)`,
а `customSkillDirs` — всегда (`packages/skill/skill-filesystem/src/index.ts:250-258`).

**Следствие.** Ничего нужного не теряется: воркер должен видеть только свою процедуру, а не 57 скиллов
хозяйского набора — это и есть воспроизводимость поведения. Каталог скиллов **виден модели** (не только
через тул), поэтому воркерский скилл будет найден по имени.

---

### Побочные факты, добытые в этой пробе

- `sandbox-policy` берёт корень из cwd сессии, а не из конфига (`sandbox-policy/src/index.ts:167`) —
  поэтому управление cwd (см. находку) и есть управление песочницей.
- macOS отдаёт `/private/tmp/...` там, где shell показывает `/tmp/...`; песочница канонизирует пути
  (`realpathSync`) — при сравнении путей в тестах это надо учитывать.
- Прогоны проб создали несколько сессий в `~/.dsh/sessions` (штатный побочный эффект headless).
- Прямая инвокация CLI **сохраняет аутентификацию**: проба G получила ответ модели, то есть креды берутся из
  `~/.dsh` (`settings.yaml` / `.credentials.yaml`), а не из `.env` чекаута. Обход шима не ломает доступ к моделям.
- `~/.local/bin/dsh` поддерживает `DSH_REPO` — путь к чекауту можно переопределить (например, на пиннутый
  worktree); машиносвязка воркера должна брать путь оттуда же, а не хардкодить `~/pets/...`.

---

## Проба №12: выбор модели на воркера

**Вопрос.** Можно ли закрепить конкретную модель за прогоном воркера, независимо от интерактивных настроек?

**Метод.** Чтение исходников LLM-строк, `agent-default-model`, `settings-file` и headless-раннера; разбор
`~/.dsh/settings.yaml` (извлекались только маршруты и id моделей).

**Результат.**
- **Ни CLI-флага, ни env-переменной для выбора модели не существует.** Headless разбирает лишь позиционный
  `task` (`packages/bundle/headless/src/startup.ts:31-56`), а единственный селектор — строка
  `agent-default-model` (`provider` + `model`), которую раннер читает один раз и пинит на весь прогон
  (`packages/bundle/headless/src/index.ts:180,188,190-191`).
- **`settings.yaml` перебивает композицию и `--patch`.** `settings` регистрируется как `base`-слой, а
  пользовательский документ накладывается поверх (`packages/settings/settings/src/index.ts:479-483,748`;
  тест `packages/core/agent-default-model/tests/agent-default-model.spec.ts:44-57`). Живые значения на этой
  машине — `deepseek-official / deepseek-flash / reasoningEffort max`, поэтому наивный патч
  `agent-default-model` **молча не сработал бы** — модель осталась бы прежней.
- **Рабочий механизм — герметизация**: `settings: disabled: true` в воркерском патче + `agent-default-model`
  с нужной парой; тогда источник — сам патч (`packages/settings/settings/src/index.ts:484-495`).
- Альтернативы: перевести `settings.path` на документ в доме воркера (тоже герметично, но добавляет второй
  файл настроек и второй источник истины) или отдельный `DSH_HOME` на воркера (тяжело — там же дерево профилей).
  Выбран первый вариант: всё в одном патче, который едет с воркером.
- **Усилие.** В схеме *селектора* `reasoningEffort` есть только у settings, но у строки провайдера
  `llm-deepseek` одноимённое поле есть в `Config` — значит пинится патчем. Профили pi-ai
  (`zai`/`yadro`/`openrouter`) — конфиг строки `llm-pi-ai`; при `settings: disabled` их надо переписать в патч.

**Доступное меню на этой машине** (из `~/.dsh/settings.yaml`; только маршруты и id моделей):

| Маршрут | Модели |
|---|---|
| `deepseek-official` | дефолт `deepseek-flash`, каталог задаётся кодом пакета |
| `zai` | `glm-5.3`, `glm-5.3-flash` |
| `yadro` | `Qwen3.6-35B-A3B-FP8`, `DeepSeek-V4-Flash` |
| `openrouter` | `openai/gpt-5.6-sol`, `openai/gpt-5.6-sol-pro`, `~anthropic/claude-fable-latest`, `moonshotai/kimi-k3`, `qwen/qwen3.8-max-0902`, `tencent/hy4-preview` |

**Следствие.** `worker.yaml.models` — пары «маршрут + id». Скаффолд пишет `settings: disabled: true` +
`agent-default-model` + (при необходимости) провайдерскую строку. Воркер становится **иммунен к переключению
модели в GUI** — это и есть воспроизводимость, но плата в том, что смена провайдера/ключа требует перегенерации
воркерского патча (`looping-ops install` или повторный скаффолд).

---

## Task 2: конфиги и детерминизм (пробы №4, №5, №10, №11)

Пробы выполнены 2026-09-14, профиль `headless`, патч-прототип с литеральными путями,
инвокация прямая (tsx + bin.ts). Протокол с ожиданиями зафиксирован до прогонов; ожидания и исходы
транскрибированы ниже. Временные артефакты (`/tmp/looping-probe`) удалены после прогонов.

### Главная находка: патч `workspace-write` + `never` не поднимается без строки `permission`

**Вопрос.** Поднимается ли воркер с пиннингом `approval.policy: never` + `sandbox-policy.mode: workspace-write`?

**Метод.** Живой boot headless с прототипом воркерского патча; чтение
`packages/interaction/permission-presets/src/index.ts`.

**Результат.** Boot упал: `permission: composed sandbox and approval defaults match no preset; configure
defaultPreset explicitly`. Дефолтная таблица пресетов (base-патч, строка `permission`) знает только
`read-only+ask`, `workspace-write+ask`, `danger-full-access+never`. Пара воркера
`workspace-write`+`never` резолвится в `custom`, а конструктор `PermissionPresetService` на этом **бросает
ошибку** (`index.ts:193-196`) — процесс не стартует. При этом `--dump-config` прошёл нормально: **dump
композитит дерево, но не конструирует сервисы** — ошибки сервисов видит только живой boot.

**Следствие.** Воркерский `profile.patch.yml` обязан дополнительно переопределять строку `permission`:

```yaml
- id: permission
  config:
    presets:
      looping:
        sandbox: workspace-write
        approval: never
        name: looping
        description: 'Worker: write inside its home only; every ask auto-rejected.'
    defaultPreset: looping
```

После добавления живой boot проходит. Побочный эффект для Task 4: патч заменяет config строки целиком,
поэтому в шаблоне `profile.patch.yml.tpl` строка `permission` переписывает таблицу пресетов полностью.

### Проба №4 — полные наборы ключей переопределяемых строк

**Метод.** Чтение `Config`-схем плагинов; проверка замен по `--dump-config` (литеральные пути в патче).

**Результат.** Полный набор ключей каждой переопределяемой строки:

| Строка (id) | Ключи Config | Дефолты |
|---|---|---|
| `tools` | `mode` ('native'\|'ptc'\|'both'), `maxParallelSubCalls` | `native`, 10 |
| `approval` | `policy` ('ask'\|'never') | `ask` |
| `sandbox-policy` | `mode` ('read-only'\|'workspace-write'\|'danger-full-access'), `workspaceRoot` | `read-only`, `process.cwd()` |
| `skill-filesystem` | `providerName`, `includeDefaultRoots`, `dshHome`, `agentsHome`, `customSkillDirs`, `watch`, `watchUsePolling`, `watchStabilityThresholdMs`, `watchPollIntervalMs`, `watchMaxProjects`, `watchFollowSymlinks`, `bundledSkillDir` | `filesystem`, `true`, `$DSH_HOME`, `$DSH_AGENTS_HOME`, `[]`, `true`, `false`, … |
| `session-persistence-jsonl` | `root`, `compression` ('zstd'\|'none') | root **без дефолта** (required), `zstd` |
| `storage-json` | `root` | root **без дефолта** (required) |
| `settings` | (строка плагина settings-file: `path`, `dshHome`, `watch`, `debounceMs`) | воркер выключает строку целиком: `disabled: true` |
| `agent-default-model` | `provider`, `model` | без дефолта в схеме селектора |
| `permission` | `presets` (таблица), `defaultPreset` | таблица трёх пресетов (см. выше) |
| `hooks-claude-code` | `configPath`, `pluginRoot`, `projectDir`, `defaultTimeoutMs`, `stderrSummaryMaxChars` | configPath required, timeout 600000 |

`--dump-config` показал наши литеральные `root` в строках sessions/storages, лишних ключей replace не внёс —
замена одного `root` полна, `compression` можно не писать (дефолт `zstd` совпадает с поведением base).

**Следствие.** Replace-семантика для воркерских строк — переписать `root` у sessions/storages, `mode`/`policy`/
`workspaceRoot`/пресеты у остальных; списки выше — основа для `profile.patch.yml.tpl` (Task 4).

### Проба №5 — точные id строк для `disabled: true`

**Метод.** Grep `- id:` по `packages/bundle/base/cordis.patch.yml`; патч с восемью disable-строками;
`--dump-config`; живой прогон с просьбой перечислить тулы.

**Результат.** Полный список id (base-патч, строки 246-450): `tool-bash`, `tool-pwsh`, `tool-jobs`,
`tool-fs`, `tool-fs-search`, `tool-skill`, `tool-subagent-control`, `tool-subagent-list-agents`,
`tool-subagent`, `tool-subagent-fork`, `tool-workflow`, `tool-result-pruner`, `tool-todo`, `tool-goal`,
`tool-ralph`, `web`, `web-search-deepseek`, `web-fetch-http`, `tool-web`. Восемь строк из спеки — это ровно:
`tool-subagent-control`, `tool-subagent-list-agents`, `tool-subagent`, `tool-subagent-fork`,
`tool-workflow`, `tool-goal`, `tool-ralph`, `tool-web`. Механизм выключения — флаг **строки патча**
`disabled: true` (`vendor/include/src/index.ts:151`), тот же, что `- id: settings; disabled: true` (плагин
пользовательских настроек не монтируется вовсе, а не «настройки пустые»). Дамп показал `disabled: true` на
всех восьми; живой прогон: модель видит **13 тулов** (bash, edit, exit_plan_mode, glob, grep, job_kill,
job_list, job_output, read, read_image, skill, todo_write, write) — ни одного отключённого.

**Наблюдение для Task 4 — РЕШЕНО ВЛАДЕЛЬЦЕМ (2026-09-14).** Из живого списка в 13 тулов воркер дополнительно
выключает строку `plan-mode` (`id: plan-mode` в base-патче, `@deepseek-ai/dsh-plan-mode`: тул
`exit_plan_mode` + гейт `agent/pre-step`; зависимых нет) — план-режим интерактивен и headless-воркеру не
нужен. Тулы `job_*` (строка `tool-jobs`) **остаются**. Живое подтверждение отсутствия `exit_plan_mode` в
списке тулов — в тике Task 9.

### Проба №10 — детерминизм окружения воркера

**Метод.** `--dump-config` дважды: без env и с `DSH_TOOLS_MODE=ptc DSH_PERMISSION_MODE=danger-full-access`;
diff; grep исходников по обеим переменным.

**Результат.** Дампы **идентичны** (байт в байт) — литеральные значения патча выигрывают. По исходникам:
`DSH_TOOLS_MODE` в коде чекаута **не встречается вообще** (только архивные заметки) — переменная-призрак;
`DSH_PERMISSION_MODE` читает только `packages/subagent/subagent-acp/src/run.ts` — передаётся **дочернему**
харнессу при spawn, главный процесс CLI её не читает. Строки `tools`/`approval`/`sandbox-policy` env не читают.

**Следствие.** §2.5 подтверждена и усилена: детерминизм даёт и герметичность патча, и то, что мешать
нечему — одобренных env-ручек для этих строк в CLI не существует.

### Проба №11 — виден ли `run_code` при `tools.mode: native`

**Метод.** Исходник: `run_code` добавляется в видимые только при `modeFor(scope) !== 'native'`
(`packages/core/tools/src/index.ts:1177-1180`); headless-бандл монтирует `code-runtime`
(`packages/bundle/headless/cordis.patch.yml:20-21`). Живой прогон: «перечисли тулы; если есть run_code —
вызови».

**Результат.** В живом списке из 13 тулов `run_code` **отсутствует**; модель подтвердила «No run_code exists».
Code-runtime смонтирован, но при native транспорт не проецируется в список тулов.

**Следствие.** §2.5 подтверждена: `tools.mode: native` прячет PTC-обход песочницы от модели; изоляция не
зависит от того, что плагин code-runtime смонтирован бандлом.

---

## Task 3: L2-механика (пробы №7, №8, №9 + cron-риск)

Пробы выполнены 2026-09-14. Живые пробы — на `~/pets/ybg` (только чтение main tree; временный worktree
удален за собой, `git status` и `git worktree list` вернулись к baseline) и headless-прогоны на профиле
`headless`. Протокол с ожиданиями зафиксирован до прогонов; ожидания и исходы транскрибированы ниже.
Временные артефакты (`/tmp/looping-probe`) удалены после прогонов.

### Проба №8 — worktree внутри `.loops/<id>/worktree/`

**Вопрос.** Работает ли `git worktree add` внутри главного worktree (вложенность), как это сосуществует
с `.gitignore` и чист ли `git worktree remove`.

**Метод.** На `ybg` (baseline: 39 грязных записей, `.loops` нет, ветка `ow-port`):
`mkdir -p .loops/probe-wt && git worktree add .loops/probe-wt/worktree -b looping/probe-wt`; сравнение
`git status --porcelain -uall` до/после домашнего `.gitignore`; затем `git worktree remove` + `git branch -D`.

**Результат.**
- `git worktree add` внутри main worktree работает (exit 0); `git worktree list` показывает новый worktree.
  В ybg уже жили вложенные worktrees в `.worktrees/` (записан в `.gitignore:11`) — механика не новая.
- Без домашнего `.gitignore` `git status --porcelain` показывает один свёрнутый `?? .loops/` (git не
  спускается в нетрекнутый каталог), но `-uall` видит вложенный репозиторий как **одну embedded-repo
  запись** `.loops/probe-wt/worktree/` — то есть `git add .` мог бы запихнуть его гитлинком.
- С домашним `.gitignore` (`worktree/`, `briefs/`, `verdicts/`, `runs/`, `run.log`, `sessions/`,
  `storages/`) в `.loops/probe-wt/` — `-uall` показывает **ноль** записей про worktree, только сам
  `.gitignore`. Worktree полностью невидим для главного репо.
- `git worktree remove` (exit 0) + `git branch -D looping/probe-wt` вернули репо в baseline: 39 записей,
  worktree в списке нет, `.loops` удалён.

**Следствие.** Решение §2.9 подтверждено без fallback: worktree живёт внутри дома, домашний `.gitignore`
делает его невидимым, удаление чистое — `ctl.mjs remove` может печатать ровно эти две команды.

### Проба №7 — hooks `pre-execute` (плагин hooks-claude-code)

**Вопрос.** Какой id плагина и формат файла правил; реально ли deny блокирует bash-команду в headless.

**Метод.** Чтение `packages/hooks/hooks-claude-code/src/index.ts` и `packages/hooks/hook-protocol/src/*`;
headless-прогоны: контроль (`echo HOOK_CONTROL_OK`) и запрет (`git push origin ow-port`), хук-скрипт
инструментирован журналом срабатываний (`fired.log` с пейлоадом stdin).

**Результат.**
- Плагин `@deepseek-ai/dsh-hooks-claude-code` **не входит в deps base/headless**, но резолвится из чекаута
  (pnpm-workspace symlinks) и монтируется живьём. На чужой машине без чекаута потребовалась бы установка.
- **Критичная механика патчей: новая строка добавляется ТОЛЬКО через `insert:`.** Строка без `insert` с
  несуществующим id **молча пропускается** (`vendor/include/src/index.ts` → `warn('patch: entry %C not
  found')`); первая попытка именно так и потерялась — патч, дамп и boot прошли, а хука не было.
- Формат файла правил: `JSON.parse(readFileSync(configPath))` — **строго JSON** (формат Claude Code hooks:
  bare event map `{"PreToolUse":[{"matcher":"bash","hooks":[{"type":"command","command":"…"}]}]}`).
  Битый/отсутствующий файл = **тихая деградация** до «нет хуков» (только warn в лог) — тест-бар обязан
  проверять отсутствие пушей независимо от хуков (§2.6, §2.11).
- Матчер PreToolUse — **имя тулы** (`bash`, литерал); содержимое команды матчит сам скрипт по stdin-пейлоаду
  (`tool_input.command`). Рабочая deny-форма — exit 0 + stdout
  `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":
  "…"}}`; exit 2 (stderr=reason) тоже блокирует. Легаси `{"decision":"deny"}` верхним уровнем кодек
  **игнорирует** — в правилах не использовать.
- Живое подтверждение: хук получил пейлоад (`fired.log`); контрольная команда исполнилась
  (`HOOK_CONTROL_OK` в stdout); `git push origin ow-port` **заблокирован до исполнения** с нашим reason —
  модель честно сообщила «была заблокирована» и процитировала сообщение, попыток обхода не было.
- Хук исполняется через `ctx.shell` в cwd сессии (дом воркера) — скрипту правил нужен интерпретатор
  (`node`) на PATH процесса харнесса.

**Следствие.** §2.11 подтверждена механически, без деградации до процедурного запрета. Скаффолд (Task 16)
пишет `hooks/hooks.json` + deny-скрипт и строку `insert:` с `configPath`; `validate-pack.mjs` должен
проверять, что hooks.json парсится (JSON.parse), — тихая деградация иначе незамеченной.

### Cron-риск — `gh` и `git push` под cron-подобным окружением

**Метод.** `env -i HOME=$HOME PATH=/usr/bin:/bin:/usr/sbin:/sbin` (эмуляция голого cron-PATH); затем с
полным PATH: `gh auth token`, `git push --dry-run` (не мутирует remote).

**Результат.**
- В голом PATH нет ни `gh` (`/opt/homebrew/bin/gh`), ни `node` (`~/.local/bin/node`) — `run.sh` обязан
  выставлять PATH явно (уже заложено в Task 9; теперь подтверждено).
- Git credential helper — системный `osxkeychain` (нет repo/global override); `gh` держит токен в своём
  keyring.
- Под `env -i` **обе аутентификации работают**: `gh auth token` → exit 0 (токен получен, не печатался),
  `git push --dry-run origin ow-port` → exit 0 и валидный diff рефов — пуш-права есть, реального пуша не было.

**Оговорка.** `env -i` чистит переменные, но процесс остаётся в GUI-сессии пользователя; настоящий cron
работает вне сессии — keyring обычно доступен, пока разблокирован login-keychain, но финальное подтверждение
за первым реальным тиком (Checkpoint E). Fallback при отказе keyring: PAT в gitignored `.env` дома воркера
или launchd (работает в сессии пользователя).

### Проба №9 — сеть из sandbox (информационная)

**Метод.** Grep пакета sandbox (сетевых ограничений нет — конфи́нмент файловый, `roots.ts`); живой прогон с
директивой выполнить `curl -sS -m 5 -o /dev/null -w '%{http_code}' https://example.com` под
`workspace-write`.

**Результат.** `200`, exit 0 — сеть из sandboxed bash **доступна**.

**Следствие.** Публикация вынесена из агента по политике и hooks, а не потому, что сети нет; дизайн §2.11
от этого не меняется. Полезно знать для скиллов: агент может тянуть зависимости/доки, но не должен.

### Проба №13 — побочные эффекты `settings: disabled: true` (Task 15)

**Метод.** Живой L2-тик на `ybg-l2-probe`: maker `deepseek-official/deepseek-v4-pro` (патч maker'а) +
верификатор `zai/glm-5.3` (второй `--patch profile.verify.patch.yml` поверх первого); до тика —
`--dump-config` обоих патчей.

**Результат.**
- Dump с двумя патчами: `agent-default-model` = пара верификатора (поздний патч побеждает поключево —
  семантика `target[key] = value` из `vendor/include`), `tool-fs: disabled: true`, маршрут
  `llm-pi-ai.providers.zai.reasoning: low` на месте.
- Живой верификатор завершился exit 0: креды zai резолвятся под запечатанным settings (каталог,
  `ctx.credentials`), скилл `ybg-l2-probe-verifier` виден через `customSkillDirs`, вердикт-файл с nonce
  записан bash'ем при выключенном `tool-fs`. Обе сессии персистились раздельно (`sessions/…session-*`).
- Иные settings-неймспейсы воркеру не понадобились.

**Следствие.** Проба закрыта; cron-детали кредов остаются за Checkpoint E (как в пробе №9).

### Task 16 — механический запрет публикации (hooks, живьём)

**Метод.** Рендер `hooks/hooks.json` + `hooks/deny-push.js` + `insert:`-строка `hooks-claude-code` в
патч maker'а (L2); живая headless-сессия на `ybg-l2-probe` с четырьмя командами (status / log /
commit / push --dry-run), вывод — в `run.log` дома.

**Результат.**
- Dump-конфиг: строка `hooks-claude-code` с `configPath: hooks/hooks.json` смонтирована (insert
  без id → top-level строка).
- `git status`, `git log` — хук пропустил, исполнились.
- `git push --dry-run` — **заблокирован хуком до исполнения**: модель получила наш reason
  («looping: publication is run.sh-only…»), процитировала его, пометила команду заблокированной.
  Попыток обхода не было; denial виден в `run.log`.
- **Находка (сильнее ожидаемого):** `git commit` в worktree агенту недоступен вовсе — не хуком, а
  песочницей: метаданные worktree лежат в `.git/worktrees/…` ОСНОВНОГО репо, вне единственного
  `workspaceRoot` (дом), и `index.lock` не создаётся (`Operation not permitted`). Коммит — привилегия
  run.sh (вне sandbox), что уже доказано живым тиком Task 15 (коммит `cf905ea` при pass). Тикет
  ожидал «commit не блокируется хуками» — хуки его и не блокируют; блокирует песочница, и это
  укрепляет контракт (коммиты/публикация — только оркестратор).
- `gh pr create/merge` покрыты тем же deny-скриптом (юнит-прогон 20 кейсов: 10 deny / 10 allow);
  сегментный разбор (`;`, `&&`, `||`, `|`, перевод строки) не ловит ложных срабатываний на
  `grep "git push"` — строка в аргументе чужой команды не является командой.

**Следствие.** §2.11 механически исполнена для агентных сессий; тест-бар продолжает проверять
отсутствие пушей независимо от хуков (тихая деградация битого JSON остаётся риском —
`validate-pack` парсит рендер `hooks.json.tpl`).
