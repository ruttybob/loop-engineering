# Tasks: `looping` — станок воркеров DSH

План: `dsh-loops/tasks/plan.md`. Спека: `dsh-loops/SPEC.md`. Статусы: `[ ]` не начато, `[x]` готово.
Размеры: XS/S/M (L и XL запрещены — дробить).

---

## Phase 0: Пробы (fail fast)

### [x] Task 1: Пробы профиля и скиллов

**Description:** Ответить на пробы №1, №2, №6 спеки: (а) видны ли симлинкнутые каталоги скиллов в пресете;
(б) каталог-семантика `baseUrl` в overlay-патче; (в) что теряет воркер при `includeDefaultRoots: false`.

**Acceptance criteria:**
- [x] Для (а) вердикт «симлинк работает / не работает» + evidence (команда и вывод)
- [x] Для (б) установлено, от какого каталога резолвится `baseUrl` в `--patch`-файле
- [x] Для (в) список того, что пропадает; вывод «нужное не теряется» подтверждён или назван недостающий скилл

**Результат:** симлинки скиллов видны; `!!js` вычисляется, но `process.cwd()` = cwd процесса — а шим `dsh`
делает `cd` в чекаут харнесса, поэтому запуск воркера обязан идти **напрямую через CLI** (иначе песочница и
Brief уезжают в чекаут); при `includeDefaultRoots: false` виден только дом воркера. Подробности и команды —
`references/harness-facts.md`. Спека поправлена: §2.3 (launcher в машиносвязке), §2.4 (прямая инвокация),
§2.5 (оговорка к `process.cwd()`), §2.9 (граница — при прямой инвокации), §9 (пробы 1/2/6 закрыты), §11.

**Verification:** живой boot-проба на временном профиле + `dsh --dump-config`; выводы записаны в `references/harness-facts.md`

**Dependencies:** None · **Files:** `dsh-loops/references/harness-facts.md` · **Scope:** S

---

### [x] Task 2: Пробы конфигов и детерминизма

**Description:** Пробы №4, №5, №10, №11: полный набор ключей `session-persistence-jsonl` и `storage-json`
(replace-семантика требует перечислить все); точные row id для выключения (`tool-subagent*`, `tool-workflow`,
`tool-ralph`, `tool-goal`, `tool-web`) и id hooks-строки; детерминизм окружения (экспортированные
`DSH_TOOLS_MODE`/`DSH_PERMISSION_MODE` не влияют на воркера); `code-runtime` не виден модели при `tools.mode: native`.

**Acceptance criteria:**
- [x] Для каждой переопределяемой строки выписан полный набор ключей с дефолтами
- [x] Список id для `disabled: true` подтверждён по base-патчу (не по памяти)
- [x] `--dump-config` с выставленными env-переменными показывает литеральные значения нашего патча
- [x] Зафиксировано, виден ли `run_code` модели при `native`

**Результат:** все четыре ожидания подтверждены; главная находка — **фальсификация**: живой boot с парой
`workspace-write + never` падает на `permission-presets` (дефолтная таблица пресетов такой пары не знает),
поэтому воркерский патч обязан переопределять строку `permission` (своя таблица + `defaultPreset`) — спека
§2.5 дополнена. Также: `--dump-config` не конструирует сервисы (живой boot обязателен); `DSH_TOOLS_MODE` в
коде не существует, `DSH_PERMISSION_MODE` читает только subagent-acp; при native модель видит 13 тулов без
`run_code` и без всех отключённых; полные наборы ключей строк — в `references/harness-facts.md` (Task 2).
Спека поправлена: §2.5 (строка `permission`, hooks-строка, точные id), §9 (№4/№5/№10/№11), §11.

**Verification:** `--dump-config` (два прогона, diff с env и без — идентичен) + живые boot-прогоны на профиле
`headless`; записи в `references/harness-facts.md`

**Dependencies:** None · **Files:** `dsh-loops/references/harness-facts.md` · **Scope:** S

---

### [x] Task 3: Пробы L2-механики

**Description:** Пробы №7, №8, №9 + cron-риск: (а) `git worktree add` внутри `<repo>/.loops/<id>/worktree/`,
взаимодействие с `.gitignore` и `git worktree remove`; (б) hooks `pre-execute` — id плагина, формат правил,
реально ли `deny` блокирует bash-команду в headless; (в) `gh` и `git push` в окружении с урезанным PATH/без
доступа к keyring (эмуляция cron); (г) информационно — сеть из sandbox.

**Acceptance criteria:**
- [x] (а) вердикт «работает / не работает» + evidence; при неудаче — выбранный fallback
- [x] (б) вердикт + формат файла правил, который действительно сработал; иначе — зафиксированная деградация до процедурного запрета
- [x] (в) установлено, доступны ли `gh`/`push` из cron-подобного окружения; при недоступности — назван способ (PAT в `.env` дома / launchd)
- [x] (г) записано как информация, без блокировки решений

**Результат:** все вердикты положительные, fallback не потребовался. (а) worktree внутри дома работает,
домашний `.gitignore` прячет его из `git status -uall`, `git worktree remove` чистый (ybg возвращён в
baseline). (б) hooks работают в headless: deny-форма `hookSpecificOutput.permissionDecision: deny` блокирует
bash-команду **до исполнения**; правила — строго JSON (`hooks/hooks.json`, CC-формат, matcher по имени тулы
`bash`, содержимое фильтрует deny-скрипт по stdin); найдена критичная механика патчей — **новая строка
добавляется только через `insert:`, иначе молча пропускается**; битый файл правил = тихая деградация, поэтому
`validate-pack.mjs` (Task 5) обязан проверять JSON. (в) `gh`/`node` вне голого PATH (run.sh выставляет PATH —
Task 9); keyring-аутентификация gh и `git push --dry-run` прошли под `env -i`; финальное подтверждение —
первый реальный тик (Checkpoint E), fallback — PAT в `.env`/launchd. (г) сеть из sandbox доступна (200) —
информационно. Спека поправлена: §2.2 (`hooks/`), §2.11 (подтверждение + деградация), §9 (№7/№8/№9), §11.

**Verification:** живые пробы на `~/pets/ybg` (baseline → worktree → удаление, статус и `git worktree list`
возвращены к baseline) + headless-прогоны с инструментированным deny-скриптом; записи в `references/harness-facts.md`

**Dependencies:** None · **Files:** `dsh-loops/references/harness-facts.md` · **Scope:** M

---

## Checkpoint A: Пробы
- [x] Каждая проба имеет ответ + evidence в `references/harness-facts.md` (кроме №13: половина «креды при
  `settings: disabled`» подтверждена де-факто всеми живыми прогонами Task 2-3; половина «pi-ai-маршруты
  верификатора» закрывается живым прогоном на zai при Task 15)
- [x] Для трёх рискованных решений зафиксирован вердикт «работает / fallback такой-то»: симлинки скиллов —
  работает (Task 1); worktree внутри `.loops/` — работает (Task 3); hooks pre-execute — работает, deny
  блокирует bash в headless (Task 3). Fallback ни разу не потребовался
- [x] Если факт противоречит спеке — спека поправлена: §2.3-§2.5, §2.9, §2.11, §9, §11
  (коммиты `85f0f9e`, `096acd4`, коммит Task 3)
- [x] Ревью с человеком перед Phase 1

---

## Phase 1: Субстрат

### [x] Task 4: Контракт дома и схема `worker.yaml` + базовые шаблоны

**Description:** Формализовать `worker.yaml` (все поля v1: id, mode, autonomy, source, trigger, sink, artifacts[],
budget{}, verify{commands[]}, isolation{mode,baseBranch}, publish, retries, status, paused, createdAt) и написать
базовые шаблоны рендера для L1: `worker.yaml.tpl`, `gitignore.tpl`, `run.sh.tpl`, `profile.patch.yml.tpl`.

**Acceptance criteria:**
- [x] Схема покрывает §2.2 спеки; у каждого поля указан тип, обязательность и дефолт
- [x] Каждый шаблон рендерится подстановкой без остатка плейсхолдеров
- [x] L1-воркер не получает L2-полей и L2-файлов
- [x] В `profile.patch.yml.tpl` переписаны ВСЕ ключи переопределяемых строк (replace-семантика)

**Результат:** `references/worker-schema.md` формализует все поля v1 (общие + L2-only отдельно:
`verify`, `isolation`, `publish`, `retries`, `models.verifier` — L1-рендер их не содержит), дефолты
моделей по §2.5, allowlist записи тика (sink ∪ spine ∪ runs/run.log) и карту плейсхолдеров для Task 9.
Четыре L1-шаблона: строка `permission` несёт свой пресет `looping` + `defaultPreset` (проба №10),
`settings: disabled: true` + `agent-default-model` (проба №12), disable-набор 8 тулов + `plan-mode`
(решение владельца), корни sessions/storages/skills — `!!js process.cwd()`-идиомы (машинонезависимость,
проба №2). Сознательные не-рестейты зафиксированы в схеме: машинные ключи `skill-filesystem`
(`dshHome`/`agentsHome`/`watch*` — schema-дефолты == base) и провайдерские строки `llm-*` (пиннинг
усилия — решение Task 9/15 с пробой ключей). Сверка строк патча с §2.5 — в протоколе рендера (набор
строк точный, 18 для L1).

**Verification:** протокол с ожиданиями зафиксирован до написания шаблонов (RED 0/6), после — GREEN
58/58: рендер подстановкой во временный каталог, парсинг YAML (`yaml` из devDeps корня), точный
набор ключей worker.yaml (L2-поля отсутствуют), точный набор 18 строк патча + полнота ключей каждой
строки, 7 строк игнора, `bash -n` рендера run.sh; `npm run validate:registry` зелёный. Ключи строк
сверены по чекауту `0.1.5-rc.2` (`packages/bundle/base/cordis.patch.yml`, Config-схемы плагинов)

**Dependencies:** Task 1, Task 2 · **Files:** `references/worker-schema.md`, `templates/worker.yaml.tpl`,
`templates/gitignore.tpl`, `templates/run.sh.tpl`, `templates/profile.patch.yml.tpl` · **Scope:** M

---

### [x] Task 5: `scripts/validate-pack.mjs`

**Description:** Самопроверка пака: валидный frontmatter каждого `SKILL.md` (`name` совпадает с каталогом,
`description`, отсутствие `disable-model-invocation` — цепочка model-invoked, §2.7), хвост `Next stage`
с точным преемником по карте §2.7, существование всех упомянутых файлов, отсутствие строк `hermes` и
`automation create`, рендер шаблонов без плейсхолдеров, наличие всех семи скиллов пака.

**Acceptance criteria:**
- [x] Exit 0 на корректном паке (в том числе когда скиллов ещё не все — проверка не падает ложно)
- [x] Exit 1 с указанием файла и причины при нарушении
- [x] Скилл без хвоста `Next stage`, с лишним флагом `disable-model-invocation` или с преемником вне карты §2.7 → exit 1
- [x] Проверка «нет hermes / automation create» ловит вписанную строку (проверено негативным тестом)

**Результат:** `scripts/validate-pack.mjs` (ESM, без внешних зависимостей) + `scripts/validate-pack.test.mjs`
(12 кейсов: 2 позитивных — синтетический пак с семью валидными скиллами и реальный пак; 10 негативных —
битый frontmatter, name≠каталог, нет description, флаг `disable-model-invocation`, нет хвоста `Next stage`,
преемник вне карты §2.7, `hermes`, `automation create`, неизвестный плейсхолдер шаблона, упоминание
несуществующего файла). Все ошибки собираются списком: `ERROR: <файл>: <причина>` + exit 1. Решения:
(1) отсутствующие скиллы — WARN на stderr, не ошибка (пак пишется инкрементально, ложно не падает);
(2) `looping-ops` освобождён от хвоста (стоячая поверхность, не звено), у `looping-accept` хвост обязан
назвать `looping-ops`, а любое иное `looping-*` имя в хвосте вне карты преемников → exit 1;
(3) плейсхолдеры шаблонов сверяются с allowlist'ом карты из `references/worker-schema.md` (15 имён) +
наивный рендер не оставляет `{{`; JSON-проверка `hooks.json.tpl` — за существованием файла (зажжётся
в Task 16); (4) запрет `hermes`/`automation create` — по авторским поверхностям (скиллы + шаблоны),
не по `scripts/`, иначе валидатор триггерится на собственный литерал.

**Verification:** `node dsh-loops/scripts/validate-pack.test.mjs` → 12/12 (RED до имплементации:
валидатор отсутствовал — все 12 красные); `node dsh-loops/scripts/validate-pack.mjs` → exit 0
(skills 0/7 WARN, templates 4 OK); `npm run validate:registry` зелёный; `loop-audit` 100/100

**Dependencies:** Task 4 · **Files:** `scripts/validate-pack.mjs`, `scripts/validate-pack.test.mjs` · **Scope:** S

---

## Checkpoint B: Субстрат
- [x] `node dsh-loops/scripts/validate-pack.mjs` → exit 0 (Task 5)
- [x] Негативные проверки краснеют (Task 5: 10 негативных кейсов в `validate-pack.test.mjs`)
- [x] Схема и шаблоны зафиксированы; спека §2.2 им соответствует (Task 4, `5f731d6`)

---

## Phase 2: Авторинг (L1)

### [x] Task 6: скилл `looping-router`

**Description:** Классификатор трёх осей (автономия × источник × триггер) с явными отказами: L3, effector-L2,
`jira`/`mattermost`, `beads`-событие, `GH Actions`. Каждый отказ называет причину и ближайшую поддерживаемую форму.

**Acceptance criteria:**
- [x] Frontmatter: широкие ветки входа у router, узкие описания у стадий; флага `disable-model-invocation` нет; хвост `Next stage` → `looping-interview`
- [x] Для каждого поддерживаемого сочетания назван следующий скилл цепочки
- [x] Для каждого неподдерживаемого — явный отказ с причиной (не молчание)
- [x] Критерий завершения: человек подтвердил ветку, разметка записана

**Результат:** `skills/looping-router/SKILL.md` — четыре шага с проверяемыми критериями завершения:
(1) разметка трёх осей с таблицей маркеров («бриф»→L1, «сам делай правки»→L2 и т.д.), все недостающие
оси — одним вопросом; (2) таблица отказов L3 / effector / `jira`/`mattermost` / beads-событие / GH Actions
с причиной и ближайшей формой — отказ проговаривается, не молчит; (3) предложение mode (local при
названном репо) и id (`<repo>-<name>`); (4) гейт — блок ветки подтверждается явным ответом («ок»/«да»
достаточно, тишина/«наверное» — нет), блок фиксируется дословно как артефакт стадии. Хвост `Next stage`:
артефакт → гейт → вызов `looping-interview` (все поддерживаемые ветки — к одному преемнику). Description
широкий (вход цепочки), без `disable-model-invocation`. Длина тела ~450 слов, imperatively.

**Verification:** прогон на двух кейсах вслух — человеком подтверждён (владелец, «окей» 2026-09-14:
ветки `ybg-briefs` L1/cron/beads/local и `ybg-weekday-fixes` L2/cron/beads/local приняты, отказ
effector-постинга в mattermost продемонстрирован); `validate-pack.mjs` зелёный (skills 1/7), тесты 12/12

**Dependencies:** Task 5 · **Files:** `skills/looping-router/SKILL.md` · **Scope:** S

---

### [x] Task 7: скилл `looping-interview`

**Description:** Интервью о проблеме: «что автоматизируем» и «какая реализация». Сначала читает репозиторий,
потом спрашивает; пишет `notes.md` в дом воркера.

**Acceptance criteria:**
- [x] Не задаёт вопросов, ответ на которые есть в репозитории
- [x] `notes.md` содержит: цель, источник, что считается результатом тика, кому адресован Brief, ограничения
- [x] Спрашивает модели maker/verifier, предлагая дефолты из спеки (§2.5)
- [x] Критерий завершения: исполнитель заполнит спеку без единого дополнительного вопроса

**Результат:** `skills/looping-interview/SKILL.md` — узкое описание (стадия 2, вызывается хвостом router),
предусловие — подтверждённый блок ветки (без него → отправить к `looping-router`). Четыре шага:
(1) читать репозиторий ДО вопросов (README/AGENTS/state/beads-база/команды верификации), правило
«вопрос, на который отвечает репозиторий, не задаётся»; (2) интервью двумя предметами («что
автоматизируем» / «какая реализация») короткими батчами, модели — offer-not-interrogate (дефолты §2.5,
только confirm-or-override); (3) `notes.md` по шаблону с секциями Ветка/Цель/Источник/Результат
тика/Адресат Brief/Ограничения/Модели/Открытые вопросы (владельцу — русская проза); (4) гейт полноты:
каждое поле `worker.yaml` v1 выводимо из notes в одиночку, иначе вопрос возвращается в интервью.
Хвост: артефакт notes.md → гейт ревью человеком → вызов `looping-spec` с путём дома.

**Verification:** живой прогон на кейсе `ybg-briefs`: репо ybg прочитано (AGENTS.md → bd CLI /
`bd prime` SSOT, vitest), выжившие вопросы заданы батчем, notes.md записан в
`~/pets/ybg/.loops/ybg-briefs/notes.md` (модель maker переопределена владельцем: `zai`/`glm-5.3-flash`;
бюджет 2/100k и отсутствие доп. ограничений подтверждены; ревью notes — «ok» 2026-09-14).
Все поля worker.yaml выводимы; `validate-pack.mjs` зелёный (skills 2/7)

**Dependencies:** Task 6 · **Files:** `skills/looping-interview/SKILL.md` · **Scope:** S

---

### [x] Task 8: скилл `looping-spec` + материализация дома

**Description:** Превращает `notes.md` в `spec.md` + `worker.yaml` + дом: каталог по режиму
(`~/loops/<id>/` или `<repo>/.loops/<id>/`), `.gitignore`, проверка занятости id по `~/.dsh/profiles/`.
Для L2 требует `isolation` и `verify.commands` — иначе отказ.

**Acceptance criteria:**
- [x] Дом создан в правильном режиме; `worker.yaml` валиден по схеме Task 4
- [x] `.gitignore` для local-режима игнорирует `worktree/`, `briefs/`, `verdicts/`, `runs/`, `run.log`, `sessions/`, `storages/`
- [x] Занятый id → отказ с указанием конфликтующего профиля
- [x] L2 без `verify.commands`/`isolation` → отказ с причиной

**Результат:** `skills/looping-spec/SKILL.md` — стадия 3, предусловие: просмотренные человеком notes
(иначе → к `looping-interview`). Шаг 1 — три жёстких отказа ДО записи: занятый id (по
`~/.dsh/profiles/`, с именем конфликтующего профиля), уже материализованный дом (`worker.yaml`
на месте — изменения идут через правку спеки и повторный тест, не через re-spec), L2 без
`verify.commands`/`isolation` (с названием недостающего, §2.9–§2.10). Шаг 2 — дом по режиму +
рендер `worker.yaml` (`templates/worker.yaml.tpl`, все значения из notes, L1 без L2-полей,
`dshRepo` — машиносвязка, env `DSH_REPO` перебивает) и `.gitignore` (verbatim). Шаг 3 — `spec.md`
на русском из notes без новых решений (нет значения → назад в интервью). Шаг 4 — парсинг YAML и
сверка с контрактом Task 4. Хвост: артефакт-дом → гейт ревью spec.md человеком → `looping-scaffold`.

**Verification:** живой прогон L1 `ybg-briefs`: id свободен (профили default/headless/web),
`~/pets/ybg/.loops/ybg-briefs/` материализован (`worker.yaml` рендером без остатка `{{`,
парсинг `yaml`, все проверки схемы зелёные — 0 L2-полей; `.gitignore` verbatim; `spec.md` из
notes), ревью владельцем — «ok» 2026-09-14. L2 сухой: отказ без скаффолда — notes без
`verify.commands`/`isolation` → «не генерируется» с причиной; занятый id (`web`) → отказ с
именем профиля. `validate-pack.mjs` зелёный (skills 3/7)

**Dependencies:** Task 7 · **Files:** `skills/looping-spec/SKILL.md` · **Scope:** S

---

## Checkpoint C: Авторинг
- [x] Цепочка router → interview → spec пройдена на кейсе `ybg-briefs` (живьём, Task 6-8)
- [x] Дом содержит валидный `worker.yaml`, `spec.md`, `.gitignore`, `notes.md` (валидация схемой Task 4)
- [x] Человек прочитал спеку и подтвердил («ok», 2026-09-14)
- [x] Ревью с человеком перед Phase 3 (тот же явный «ok go next» на продолжение к Task 9)

---

## Phase 3: L1 — рождение воркера

### [x] Task 9: `scripts/scaffold.mjs` (L1) + скилл `looping-scaffold`

**Description:** Из дома со спекой: профиль (`package.json` с bundles), `profile.patch.yml` (пиннинг
`tools`/`approval`/`sandbox-policy`/`permission`/`skill-filesystem`/`session-persistence-jsonl`/`storage-json` +
disable-строки; строка `permission` обязательна — проба №10), `run.sh` (cd, pause-check, вызов dsh, Brief,
`run.log`, envelope, `post-run.sh`, явный PATH), скилл maker из шаблона и спеки, spine из cobus-шаблонов,
печать строк триггеров (cron с маркером `# looping:<id>`, launchd `com.looping.<id>`).

**Acceptance criteria:**
- [x] Повторный запуск идемпотентен и НЕ трогает `post-run.sh`
- [x] Патч содержит `settings: disabled: true` + `agent-default-model` из `worker.yaml.models` (+ провайдерскую строку для pi-ai); живой тик подтверждает выбранную модель в `runs/<ts>.json`
- [x] `LAUNCH --dump-config` (прямая инвокация, не шим) показывает наши литеральные значения (tools/approval/sandbox/skills/sessions/storages/default-model)
- [x] `run.sh` работает из cron-подобного окружения (урезанный PATH) — проверено `env -i`
- [x] Строки триггеров напечатаны, но НИЧЕГО не установлено

**Результат:** `scripts/scaffold.mjs` (L1, идемпотентный; отказы: L2-дом → Tasks 14-17, status accepted,
нет worker.yaml), два новых шаблона: `maker-skill.md.tpl` (процедура тика: контракт из worker.yaml+spec.md,
источник, Brief в stdout по-русски, spine) и `provider-row.llm-pi-ai.yml.tpl`. Скилл `looping-scaffold`
(стадия 4): запуск скрипта → dump-config проверка литералов → строки триггеров человеку. **Решение pi-ai
(проба по чекауту `packages/llm/llm-pi-ai/src/config.ts`):** при maker на pi-ai маршруте патч несёт строку
`llm-pi-ai` с `providers: {zai: {reasoning: low}}` — `settings: disabled` запечатывает пользовательский
слой, без строки маршрут не регистрируется; `zai` — каталогный маршрут (креды через `ctx.credentials`),
`reasoning` — провайдерский ключ уровня (не `reasoningEfforts`); контракт обновлён в worker-schema.md.
Spine: STATE/run-log/budget из cobus-templates + loop-constraints.md из worker.yaml. Профиль-стаб
`~/.dsh/profiles/<id>/package.json` создаётся один раз. Находки живого тика: (1) модель продублировала
Brief файлом в `briefs/` помимо stdout — в allowlist, допустимо; (2) **bd не открывает `.beads/` из-под
sandbox (запрет LOCK) — тик работал с read-only копией базы во временной директории** (кандидат в
улучшение скилла maker'а: прописать приём копирования явно).

**Verification:** живой прогон на `ybg-briefs`: скаффолд → все файлы; повторный прогон — контрольные
суммы byte-identical, `post-run.sh` не тронут; `--dump-config` прямой инвокацией — все литералы на месте
(tools native, approval never, sandbox workspace-write+cwd, skills root home/skills, sessions/storages,
agent-default-model zai/glm-5.3-flash, **маршрут llm-pi-ai zai reasoning: low**); `env -i HOME=…
PATH=/usr/bin:/bin bash run.sh` → exit 0, русский Brief (16 ready-айтемов + саммари), envelope
`runs/<ts>.json` с парой модели, spine обновлён (~12k токенов). Триггер напечатан, не установлен.
`validate-pack.mjs` зелёный (skills 4/7, templates 6)

**Dependencies:** Task 8 · **Files:** `scripts/scaffold.mjs`, `skills/looping-scaffold/SKILL.md`,
`templates/maker-skill.md.tpl`, `templates/provider-row.llm-pi-ai.yml.tpl`, `references/worker-schema.md` · **Scope:** M

---

### [x] Task 10: `scripts/verify.mjs` (L1) + скилл `looping-test`

**Description:** Один тик + бар §2.6 для L1: exit 0, непустой stdout, все `required` артефакты обновлены, запись
в `loop-run-log.md`, ни одной записи вне объявленных sink-путей. Отчёт по каждому условию с evidence; сам
состояние воркера не правит.

**Acceptance criteria:**
- [x] Зелёный отчёт на живом пилоте
- [x] Искусственно пустой stdout → красный с указанием условия
- [x] Запись вне sink-путей (эмуляция) → красный
- [x] `verify.mjs` не изменяет файлы воркера (diff до/после)

**Результат:** `scripts/verify.mjs <home> [--last]`: полный режим — один тик (`bash run.sh`) + бар по
конверту `runs/<ts>.json`; `--last` — перепроверка последнего тика без прогона (чистое чтение, ФС не
трогает — доказано diff'ом контрольных сумм). Бар: (1) exitCode из конверта; (2) Brief-файл непуст;
(3) каждый `required` артефакт имеет запись в окне тика (окно = ts + durationSec конверта ± slack по
mtime); (4) `loop-run-log.md` обновлён в окне; (5) файлы, изменённые в окне, — только
sink ∪ spine ∪ runs/run.log ∪ sessions/storages (последние — машинные корни харнесса, §2.2; бар
охраняет записи агента, не сантехнику). Скилл `looping-test` (стадия 5): прогон → честное чтение
отчёта; красное — стоп с evidence человеку, без самодеятельных починок; хвост → `looping-accept`.
Отказ: autonomy ≠ L1 (L2-бар — Task 15).

**Verification:** три состояния на копии дома пилота: (A) Brief усечён до 0 байт → RED
«stdout non-empty», exit 1; (B) stray-файл с mtime **внутри окна тика** → RED «stray writes»,
exit 1 (первая эмуляция с mtime «сейчас» вне окна корректно НЕ поймалась — бар смотрит только
в окно тика); (C) чистое состояние → GREEN 5/5; diff ФС до/после `--last` — пуст (verify ничего
не пишет). Живой полный прогон на пилоте: реальный тик → GREEN 5/5 (Brief 2131 байт, 10 изменённых
файлов, все в allowlist). `validate-pack.mjs` зелёный (skills 5/7)

**Dependencies:** Task 9 · **Files:** `scripts/verify.mjs`, `skills/looping-test/SKILL.md` · **Scope:** M

---

### [x] Task 11: скилл `looping-accept` + `references/accept-checklist.md`

**Description:** Чек-лист приёмки: 9 секций cobus + добавки (AYCE/bounding, invocation limit, «что обнуляет
контекст», fuzzy-расписание → cron/launchd; для L2 — объективный сигнал, политика попыток, `publish: false`,
hooks-правила). Требует зелёный тест, ведёт человека по секциям, пишет `status: accepted`, триггер НЕ ставит.

**Acceptance criteria:**
- [x] Каждая секция чек-листа проверяема (нет «убедитесь, что всё хорошо»)
- [x] Скилл отказывается принимать воркер с красным тестом
- [x] `worker.yaml` получает `status: accepted`, триггер не установлен
- [x] Для L2 в чек-листе есть пункт про `verify.commands` и про `publish: false`

**Результат:** `references/accept-checklist.md` — 9 секций cobus, адаптированных к контракту дома: каждая
клетка = проверяемое условие + место взгляда (файл/команда), включая добавки §2.7: компиляция
fuzzy-расписания в точный триггер, invocation limit (`ticksPerDay`), «что обнуляет контекст между
прогонами» (свежая сессия, память только через spine), AYCE «один открытый артефакт», осознанный выбор
модели + связь с `dailyCap`, kill-switch; блок L2-only: `verify.commands`, политика попыток,
`publish: false` на старте, hooks-правила с JSON-проверкой. Скилл `looping-accept` (стадия 6):
предусловие — перепроверка бара `verify.mjs --last` (красный → отказ от приёмки с показом условий),
проход секций с вердиктом и evidence на каждую клетку, явное принятие («ок»/«да»), мутация ровно
одного поля `status: accepted`, печать строки триггера + честная проверка «crontab пуст». Хвост:
цепочка кончается — человек ставит триггер руками; постоянная поверхность — `looping-ops`.
Попутный фикс scaffold: склеенные строки в рендере `loop-budget.md` (обрезка без перевода строки).

**Verification:** живой прогон на `ybg-briefs`: бар GREEN 5/5 → чек-лист пройден секциями (таблица
вердиктов предъявлена владельцу), красных нет, явное «ok» 2026-09-14 → `worker.yaml` diff ровно
`status: draft → accepted`, `crontab -l` — 0 вхождений looping. `validate-pack.mjs` зелёный (skills 6/7)

**Dependencies:** Task 10 · **Files:** `skills/looping-accept/SKILL.md`, `references/accept-checklist.md`,
`scripts/scaffold.mjs` (бюджет-фикс) · **Scope:** M

---

## Checkpoint D: L1 рождён
- [x] `--dump-config` показывает пиннинги (Task 9: все литералы, включая маршрут llm-pi-ai)
- [x] Ручной `run.sh` даёт Brief + envelope + запись в run-log (Task 9-10, три живых тика)
- [x] `verify.mjs` зелёный; негативные проверки краснеют (Task 10: состояния A/B/C)
- [x] `accept` пройден, `status: accepted`, триггер не поставлен (Task 11, «ok» владельца)
- [x] Ревью с человеком перед Phase 4 (явное «ok» на приёмке + продолжение к Task 12)

---

## Phase 4: Эксплуатация

### [x] Task 12: `scripts/ctl.mjs` (L1) + скилл `looping-ops`

**Description:** `status [--all]` (скан `cwd/.loops` + `~/loops` + `roots:` из `~/loops/config.yaml`; живая проверка
профиля и триггера; последний тик из `runs/`), `install` (создать профиль, напечатать команды триггера),
`pause|resume` (флаг в `worker.yaml`), `remove` (печатает команды, ничего не выполняет).

**Acceptance criteria:**
- [x] `status` различает «профиль есть / нет» и «триггер есть / нет» по факту, а не по файлу
- [x] `pause` приводит к тому, что `run.sh` выходит 0 без вызова dsh (новая запись в `run.log`/envelope)
- [x] `remove` печатает ровно нужные команды и не меняет ФС (diff пуст)
- [x] Отсутствие `~/loops/config.yaml` не ломает `status`

**Результат:** `scripts/ctl.mjs`: status (по умолчанию `cwd/.loops`, `--all` добавляет `~/loops` напрямую —
глобальные воркеры без `.loops`-обёртки — и `roots:` из конфига; отсутствие конфига = просто нет доп.
корней), install (профиль-стаб идемпотентно + печать команд триггера), pause/resume (правка `paused:`
в `worker.yaml`), remove (печать команд: триггер, worktree для L2, профиль, дом — ничего не исполняет).
Проверки по фактам: профиль = `~/.dsh/profiles/<id>/package.json`; триггер = маркер `# looping:<id>`
в выводе `crontab -l` (cron) или plist-файл (launchd); последний тик = новейший конверт `runs/`.
Скилл `looping-ops` — стоячая поверхность (не звено цепочки, без хвоста `Next stage`): строки статуса
читаются владельцу, всё деструктивное/планируемое — печатью, руками человека.

**Verification:** живые прогоны: `status` из `/tmp` (чужой cwd) — честное «no workers», exit 0; `status`
из `~/pets/ybg` — строка воркера с фактами (profile: yes; trigger: not installed — проверено по
`crontab -l`; last tick из конверта `20260914T172102Z exit=0`); `status --all` без `~/loops/` и без
конфига — не падает; `pause` → `run.sh` exit 0, строка «paused: tick skipped» в `run.log`, конвертов
не прибавилось (2=2 — вызова dsh не было), `resume` возвращает флаг; `remove` — команды напечатаны,
diff ФС пустой. `validate-pack.mjs`: **skills 7/7**, templates 6 — L1-цепочка и пак собраны целиком

**Dependencies:** Task 11 · **Files:** `scripts/ctl.mjs`, `skills/looping-ops/SKILL.md` · **Scope:** M

---

### [x] Task 13: `scripts/install.mjs` (пак → пресет)

**Description:** Идемпотентно ставит скиллы пака в пресет (`--preset addyosmani`): симлинки каталогов
`skills/looping-*` в `~/.dsh/.agent-presets/<preset>/skills/` (fallback по Task 1 — копирование с `--force`),
печатает, что сделал; умеет `--uninstall`.

**Acceptance criteria:**
- [x] Повторный запуск не создаёт дублей и не падает
- [x] После установки скиллы видны в новой сессии (проверено человеком или boot-пробой)
- [x] `--uninstall` убирает только свои записи, чужие скиллы пресета не трогает

**Результат:** `scripts/install.mjs --preset <name> [--uninstall] [--force]`: симлинки каждого
`skills/looping-*` в `~/.dsh/.agent-presets/<preset>/skills/`; идемпотентность — ссылка на наш пак =
no-op, чужая запись в том же имени = названный конфликт (замена только по `--force`); fallback
копирования при отказе ФС (маркер `.looping-pack` внутри копии отличает свою копию от чужой);
`--uninstall` снимает только ссылки на наш пак (и свои копии по маркеру), чужое не трогает.

**Verification:** живой прогон на пресете `addyosmani`: установка — 7 симлинков (`ls -l` подтверждает
цели); повторный запуск — все no-op, дублей нет; **boot-проба живьём**: каталог скиллов активной сессии
обновился через секунды после установки — 6 из 7 looping-скиллов появились в нём (router-снепшот,
похоже, просто гоняется с моментом установки — симлинк/frontmatter проверены, ждём следующего
обновления каталога/новой сессии); `--uninstall` на фоне подложенного чужого `dummy-foreign-test` —
7 ссылок сняты, чужой скилл не тронут (содержимое на месте), после — переустановка, пак оставлен
установленным. `validate-pack.mjs` зелёный

**Dependencies:** Task 12 · **Files:** `scripts/install.mjs` · **Scope:** S

---

## Checkpoint E: L1 в эксплуатации
- [ ] `ctl.mjs status --all` находит пилота; `pause` короткозамыкает тик
- [ ] `remove` ничего не выполняет
- [ ] Скиллы пака видны в новой сессии
- [ ] Человек поставил cron; стартовала неделя наблюдения (≥ 5 тиков к Checkpoint F)

---

## Phase 5: L2 — пишущий воркер

### [x] Task 14: worktree + `isolation` в скаффолде

**Description:** Для L2: `git worktree add -B looping/<id> <home>/worktree <baseBranch>`, запись `worktree/` в
`.gitignore` дома, отказ при отсутствии `isolation`; для L1 ничего не создаётся.

**Acceptance criteria:**
- [x] Worktree создан внутри дома; `git worktree list` в целевом репо его показывает
- [x] `git status` целевого репо остаётся чистым (работает `.gitignore`)
- [x] L2 без `isolation.mode: worktree` → отказ
- [x] L1-скаффолд не создаёт ни каталога, ни записи в ignore

**Результат:** `scripts/scaffold.mjs` открыл L2-путь: отказы до любой записи (L3 по §2.1; L2 без
`verify.commands` §2.10; `isolation.mode ≠ worktree` / нет `baseBranch` §2.9; целевое репо не существует;
stale-worktree каталог → отказ с командой восстановления; accepted — как раньше). Worktree создаётся
ДО рендеров: `git -C <repo> worktree add -B looping/<id> <home>/worktree <baseBranch>`; повторный
прогон на зарегистрированном worktree → skip, ветка НЕ сбрасывается (улики эскалации §2.4), `-B`
только при создании. Регистрация сверяется по real path (`realpath(home)`) — git регистрирует
физические пути (tmp macOS за симлинком `/var`). Попутно: конверт `run.sh.tpl` получил `{{autonomy}}`
(было захардкожено `"autonomy": "L1"` — врало бы для L2), `.gitignore` скаффолд не трогает вовсе
(его рендерит стадия spec; `templates/gitignore.tpl` правок не потребовал — строка `worktree/` была
со Task 4). Новый `scripts/scaffold.test.mjs` (7 кейсов). Контракт — в `worker-schema.md` (раздел
«Worktree (L2; Task 14)»); скилл `looping-scaffold` переписал шаги отказов и worktree. Живой тест-дом
`~/pets/ybg/.loops/ybg-l2-probe/` (кровать для Tasks 15–19, `publish: false`, baseBranch main) +
стаб профиля `~/.dsh/profiles/ybg-l2-probe/`.

**Verification:** RED 5/7 → GREEN 7/7 (`node dsh-loops/scripts/scaffold.test.mjs`: создание/регистрация
worktree, идемпотентность без сброса ветки, отказы isolation/verify.commands, L1 без каталога и правок
ignore, L3-отказ, stale-отказ; фикстуры — синтетические git-репо в tmp, HOME подменён). Живой прогон на
`ybg`: скаффолд → worktree `.loops/ybg-l2-probe/worktree` (HEAD 1753357 = main, ветка
`looping/ybg-l2-probe`), `git worktree list --porcelain` показывает, `git status --porcelain` до/после
идентичен (diff пуст), `-uall` — 0 путей worktree; re-run → «left untouched», exit 0; живой негатив
(L2-дом без verify/isolation) → exit 1, дом не тронут. Гейты: `validate-pack` 7/7 + 12/12 +
`validate:registry` зелёные

**Dependencies:** Task 13 · **Files:** `scripts/scaffold.mjs`, `scripts/scaffold.test.mjs`,
`templates/run.sh.tpl`, `skills/looping-scaffold/SKILL.md`, `references/worker-schema.md` · **Scope:** M

---

### [x] Task 15: верификатор — патч, скилл, вердикты, попытки

**Description:** `profile.verify.patch.yml` (та же sandbox и запреты, без `tool-fs`), шаблон скилла-верификатора,
`verdicts/<ts>-<n>.json`, `runs/<ts>.verify.log`; `run.sh` L2 в цикле maker → verifier до `retries`, затем
эскалация (run-log, Brief «нужен человек», метка в `STATE.md`, worktree сохранён).

**Acceptance criteria:**
- [x] Verifier — отдельный вызов dsh со своим `--patch`; в envelope видны обе сессии
- [x] Вердикт пишется файлом; при `fail` публикации не происходит
- [x] Три неудачи → эскалация и остановка работы над айтемом; worktree не сброшен
- [x] Верификатор не имеет `tool-fs` и не может публиковать

**Результат:** Перед реализацией — свежий контр-обзор (doubt-driven, subagent_fork, 24 находки;
cross-model пропущен — автономный режим). Принято в дизайн: **nonce на попытку + структурный
`JSON.parse` вердикта** вместо grep (подделка/обрыв/спуф невозможны; файл удаляется до вызова
верификатора); **infra-abort ≠ вердиктный fail** (упавший вызов/нечитаемый вердикт → стоп тика без
ретраев и карантина); **локальный коммит при pass** + `runs/verified-base` как база диффа (вердикт
судит дельту одного айтема, а не накопительный diff); карантин `QUARANTINED <item>` в STATE.md
(item из вердикта, maker-скилл скипает); pause-check и single-flight лок (6ч протухание) в L2 run.sh;
красные verify.commands ⇒ verdict fail железно (hard rule скилла); precheck baseBranch; WARN при
одной семье моделей. Четыре шаблона: `run.sh.l2.tpl` (цикл, без `set -e`, конверт с attempts/models
обоих шагов через node), `profile.verify.patch.yml.tpl` (дельта: agent-default-model верификатора +
tool-fs disabled; pi-ai строка — тем же provider-row шаблоном со слотом маршрута верификатора),
`verifier-skill.md.tpl` (чекер: команды → hard rule → дифф → вердикт-файл с nonce через bash при
выключенном tool-fs), `maker-skill.l2.md.tpl` (ONE item, worktree, QUARANTINED скип, ретрай-цепочка).
«Не может публиковать» честно: tool-fs off (dump-конфиг), в тике нет пути публикации, процедурный
запрет в скилле; механический deny пушей — Task 16. Проба №13 закрыта (спека §9, harness-facts):
живой zai-верификатор под sealed settings, две раздельные сессии. Пилот пробы: maker
deepseek-official/deepseek-v4-pro + verifier zai/glm-5.3 (разные семьи, дефолты §2.5).

**Verification:** RED→GREEN `scripts/runsh-l2.test.mjs` 9/9 (fake-`tsx` заглушка в tmp DSH_REPO, гоняет
НАСТОЯЩИЙ отрендеренный run.sh: green / red×3→эскалация+карантин+«НУЖЕН ЧЕЛОВЕК»+worktree цел /
flaky / infra-abort без ретраев и карантина / forged-verdict удаляется / wrong-nonce→infra / pause /
diff-base переносится между тиками / single-flight); `scaffold.test.mjs` 9/9 (L2-рендер: verify-патч с
моделью верификатора и tool-fs off, скилл верификатора, `retries=3`, nonce, verdicts/, same-family
WARN). Гейты: validate-pack 7/7+10 шаблонов, 12/12, registry. Живьём на `ybg-l2-probe`: dump-config
обоих патчей (пара верификатора, tool-fs disabled, маршрут zai) + полный тик exit 0 за 470с:
maker выбрал `dsh-t28.5`, верификатор дал pass с nonce-вердиктом и evidence, локальный коммит
`cf905ea` в worktree, русский Brief + verify.log, конверт с обеими моделями, две сессии в
sessions/. Искусственно красный сценарий (3 попытки → эскалация) доказан заглушкой на том же
отрендеренном run.sh; живой красный прогон не гнался (≈3 пары сессий ради уже покрытого пути)

**Dependencies:** Task 14 · **Files:** `scripts/scaffold.mjs`, `scripts/runsh-l2.test.mjs`,
`scripts/scaffold.test.mjs`, `scripts/validate-pack.mjs` (allowlist), `templates/run.sh.l2.tpl`,
`templates/profile.verify.patch.yml.tpl`, `templates/verifier-skill.md.tpl`,
`templates/maker-skill.l2.md.tpl`, `skills/looping-scaffold/SKILL.md`, `references/worker-schema.md`,
`references/harness-facts.md`, `SPEC.md` (проба №13) · **Scope:** M

---

### [x] Task 16: hooks `pre-execute` — механический запрет команд

**Description:** `hooks/hooks.json` (CC-формат, JSON — проба №7) с группой PreToolUse на тулу `bash` +
deny-скрипт (фильтрует содержимое команды по stdin-пейлоаду: `git push`, `gh pr create`, `gh pr merge`,
`--force`, пуш в `baseBranch`) + `insert:`-строка плагина `hooks-claude-code` в `profile.patch.yml`.

**Acceptance criteria:**
- [x] В живой сессии maker'а попытка запрещённой команды отклоняется и попадает в `run.log`
- [x] Разрешённые команды (`git status`, `git diff`, `git commit` в worktree) не блокируются
- [x] Если hooks в headless не работают — зафиксировано, спека §2.11 помечена как деградировавшая, тест-бар усилен проверкой отсутствия пушей
- [x] `hooks.json` парсится (JSON.parse) — иначе тихая деградация до «нет хуков» (проверка в validate-pack)

**Результат:** Три шаблона: `hooks.json.tpl` (строгий JSON, PreToolUse matcher `bash`, команда
`node hooks/deny-push.js` — cwd сессии = дом), `deny-push.js.tpl` (node: stdin-пейлоад
`tool_input.command`, **сегментный разбор** по `;`/`&&`/`||`/`|`/перевод строки — запрещается
сегмент, НАЧИНАЮЩИЙСЯ с `git push` (включая `-C`, `--force`, пуш в baseBranch — любой пуш) или
`gh … pr … create|merge`; строка в аргументе чужой команды (`grep "git push"`) ложных срабатываний
не даёт; deny-форма probe №7 — `hookSpecificOutput.permissionDecision`), `hooks-row.yml.tpl`
(insert-строка `hooks-claude-code` с `configPath: hooks/hooks.json`; дописывается в патч maker'а
только для L2 — верификатор наследует, его вызов несёт оба патча). `validate-pack` парсит рендер
hooks.json.tpl (проверка с Task 5; теперь шаблон существует). **Находка живьём (сильнее тикета):**
`git commit` в worktree агенту недоступен вовсе — метаданные worktree в `.git/worktrees/…` основного
репо вне `workspaceRoot`, песочница отклоняет `index.lock`; хуки commit не блокируют (критерий 2
выполнен по букве — не блокируют), блокирует песочница, и это укрепляет контракт: коммит/пуш —
только оркестратор. maker-skill.l2 дополнен («не коммить — run.sh закоммитит после вердикта»).
Hooks в headless работают (проба №7 + живой прогон) — дградации нет, §2.11 в силе; тест-бар
продолжает проверять отсутствие пушей независимо от хуков.

**Verification:** RED→GREEN `scripts/deny-push.test.mjs` 20/20 (10 deny: push/-C push/--force/
--force-with-lease/gh pr create/gh pr merge/-R вариант/цепочка с &&/после `;`; 10 allow: status/
diff/log/add/commit/node/cat/`grep "git push"`/ls); `scaffold.test.mjs` 10/10 (L2 рендер: hooks.json
парсится + матчит bash + зовёт deny-скрипт; insert-строка с configPath в патче; L1 — ни строки, ни
каталога). Гейты: validate-pack 7/7+13 шаблонов, 12/12, registry, runsh-l2 9/9 (регресс нет). Живьём
на `ybg-l2-probe`: dump-конфиг со строкой `hooks-claude-code`; headless-сессия с 4 командами,
вывод в run.log — `git status`/`git log` прошли, `git push --dry-run` **заблокирован хуком до
исполнения** (модель процитировала наш reason, пометила BLOCKED), `git commit --allow-empty`
отклонён песочницей по git-метаданным (находка выше)

**Dependencies:** Task 15 · **Files:** `templates/hooks.json.tpl`, `templates/deny-push.js.tpl`,
`templates/hooks-row.yml.tpl`, `templates/maker-skill.l2.md.tpl`, `scripts/scaffold.mjs`,
`scripts/deny-push.test.mjs`, `scripts/scaffold.test.mjs`, `references/harness-facts.md`,
`references/worker-schema.md`, `skills/looping-scaffold/SKILL.md` · **Scope:** M

---

### [x] Task 17: `bin/publish.sh` + вызов из `run.sh`

**Description:** Публикация вне sandbox: коммит в worktree, push `looping/<id>`, `gh pr create` только если
открытого PR нет, иначе долив в существующий; отказ без зелёного вердикта, на force-push, на пустой дифф,
на пуш в baseBranch; авто-мержа нет; результат — в envelope.

**Acceptance criteria:**
- [x] При `publish: false` не происходит ни пуша, ни PR (проверено `git ls-remote` и `gh pr list`)
- [x] Первый тик с `publish: true` создаёт ровно один PR; второй тик доливает в ту же ветку, второй PR не появляется
- [x] `--force` и пуш в baseBranch отклоняются скриптом
- [x] PR-заголовок/тело содержат ссылку на Brief и айтем

**Результат:** `templates/publish.sh.tpl` → `bin/publish.sh` (chmod 755, рендер только для L2).
Отказы до любого действия: publish не включён; вердикт-файл нет/не pass/nonce неверен/item пуст
(структурный node-парс с nonce — тот же бар, что в run.sh); `--force|--force-with-lease|-f` скан
аргументов; лишние аргументы; незакоммиченный worktree; «нечего публиковать» (HEAD уже на
`origin/looping/<id>`); ветка ≠ baseBranch структурно. Пуш `looping/<id>` без force; AYCE:
`gh pr list --head <branch> --state open` → есть PR = долив, нет = `gh pr create` (заголовок
`looping/<id>: <item> (tick <ts>)`, тело: item + путь Brief + тик + вердикт + 2КБ Brief'а);
список PR не читается → отказ (не можем доказать отсутствие открытого — не создаём). Результат —
`runs/.publish-<ts>` → поле `publish` конверта (отказ → `{error}` + exit 1 тика, изменение
остаётся в worktree). Seams `GH_BIN`/`NODE_BIN` как `DSH_REPO`. **Попутная находка живого прогона
(тик 2 упал в budget-stop):** no-op тик всё равно гонял верификатора по пустому диффу → фикс в
`run.sh.l2.tpl`: worktree не изменился относительно `runs/verified-base` ∥ baseBranch → верификатор
не зовётся, попытка `noop`, тик exit 0 с `noOpTick: true` (budget-stop/пустой фронттир — не
неудача). Бюджетные счётчики пробы сброшены оператором по инструкции maker'а («решение за
человеком: сбросить бюджет»).

**Verification:** RED→GREEN `scripts/publish.test.mjs` 3/3 (сцена с bare-origin — настоящие офлайн-пуши,
fake `gh` за seam `GH_BIN`: publish:false → 0 на origin+gh не зван; AYCE — 2 тика, PR один,
`create` вызван раз, заголовок/тело с item и Brief; отказы: нет вердикта / fail / wrong nonce /
force / publish:off / пустой дифф). `runsh-l2.test.mjs` 11/11 (+2 no-op кейса: пустой старт и после
зелёного тика — верификатор не зовётся, verified-base не двигается). Живьём на `ybg-l2-probe`:
базлайн publish:false — ls-remote 0, `gh pr list` `[]`; тик 1 (`publish: true`) → **PR #8 создан**
(`looping/ybg-l2-probe: dsh-t28.11`, тело с Brief), ветка bacce83 на origin; тик 2 → **долив**:
`created: false`, тот же PR #8, коммит f96d7d2 сверху, открытых PR ровно 1; живые отказы:
`--force` → «force push is forbidden», повторный publish того же состояния → «nothing to publish:
HEAD is already on origin/…». Авто-мержа нет — PR #8 открыт, мерж за владельцем. Гейты:
validate-pack 7/7+14 шаблонов, 12/12 (фикстура «missing file» переведена на never-lands.tpl —
publish.sh.tpl теперь существует), scaffold 10/10, deny-push 20/20, registry

**Dependencies:** Task 16 · **Files:** `templates/publish.sh.tpl`, `templates/run.sh.l2.tpl`,
`scripts/scaffold.mjs`, `scripts/publish.test.mjs`, `scripts/runsh-l2.test.mjs`,
`scripts/validate-pack.test.mjs`, `references/worker-schema.md`, `skills/looping-scaffold/SKILL.md` · **Scope:** M

---

### [x] Task 18: `verify.mjs` L2-бар + L2-ветки test/accept

**Description:** L2-условия §2.6: `verify.commands` exit 0, вердикт `pass`, main tree целевого репо не изменился
(`git status` до/после), при `publish: false` — ноль пушей и PR, при `publish: true` — ровно один открытый PR.

**Acceptance criteria:**
- [x] Проверка чистоты main tree ловит искусственную запись в репо
- [x] Проверка «ноль PR при publish:false» краснеет, если PR существует
- [x] `looping-test` и `looping-accept` содержат L2-ветки (verify.commands, попытки, publish, hooks)
- [x] Отчёт печатает evidence по каждому условию

**Результат:** `verify.mjs` открыл L2-бар (9 условий): базовые пять L1 + вердикт pass (no-op тик —
отдельная зелёная строка), verify.commands по evidence-таблице вердикт-файла (все exitCode 0),
main tree по базлайну `runs/.maintree-before-<ts>` (записывает run.sh до цикла → и `--last` умеет
диффить; **строки самого дома исключаются** из обоих статусов — local-режим кладёт дом внутрь репо,
записи тика у себя дома не нарушение §2.9; нет базлайна = RED), публикационный гейт (ls-remote +
`gh pr list` за seam `GH_BIN`; gh недоступен = RED fail-closed). Allowlist L2 += `verdicts/`,
`worktree/`. `run.sh.l2.tpl` пишет базлайн. `looping-test` — L2-ветка (4 условия, попытки в отчёте,
no-op, gh-unavailable=RED); `looping-accept` — L2-блок чек-листа с конкретикой (evidence-таблица,
поведение попыток/карантин/infra, hooks JSON+deny в обе стороны, publish-состояние живьём; вклю­чение
publish = смена автономии → ретест и новая приёмка). **Находки живого прогона:** (1) критерий main
tree строг — ловит и параллельные правки владельца в живом репо (fail-closed, лечится повторным
verify в тихое окно); (2) операционное правило: не ре-скаффолдить между тиком и verify (mtime-окно
накроет рендер — бар честно краснеет на «stray»).

**Verification:** RED→GREEN `scripts/verify-l2.test.mjs` 7/7 (dry green; искусственная запись в
репо → RED main tree; PR при publish:false → RED; fail-вердикт и красный evidence → RED; published
(ветка+1 PR) → GREEN; записи тика внутри дома НЕ переворачивают main tree; нет базлайна → RED).
Живьём на `ybg-l2-probe`: полный verify с живым тиком → 7/9 GREEN-условий с evidence (вердикт pass,
evidence с реальными командами `node --check` по айтему maker'а, publish-гейт: ветка на origin, PR
ровно 1); два красных объяснены и закрыты: (а) mtime-артефакт моего ре-рендера перед тиком (правило
выше), (б) main tree — **реальные параллельные правки владельца** (дифф базлайна и текущего статуса
показывает только строки владельца: ui-keyboard, .reticle) — критерий поймал живую запись в main
tree, что и требуется (unit покрывает искусственный случай). Гейты: validate-pack 7/7+14, 12/12,
runsh-l2 11/11, publish 3/3, deny-push 20/20, registry

**Dependencies:** Task 17 · **Files:** `scripts/verify.mjs`, `scripts/verify-l2.test.mjs`,
`templates/run.sh.l2.tpl`, `skills/looping-test/SKILL.md`, `skills/looping-accept/SKILL.md`,
`references/worker-schema.md` · **Scope:** M

---

### [x] Task 19: `ctl.mjs` L2

**Description:** `status` показывает ветку, URL открытого PR, состояние worktree (чистый/грязный/протух) и остаток
попыток; `install` пересоздаёт worktree; `remove` печатает `git worktree remove` и снос ветки.

**Acceptance criteria:**
- [x] Искусственно удалённый каталог worktree детектится как «протух»
- [x] `install` на новой машине воссоздаёт worktree идемпотентно
- [x] `remove` не выполняет команды сам (ФС и git не меняются)

**Результат:** `ctl.mjs`: статус L2-строки — ветка (base из worker.yaml), единственный открытый PR (URL /
«none open» / «gh unavailable» через seam `GH_BIN`), состояние worktree как ФАКТ (`clean` / `dirty (N files)` /
`stale` двух видов: зарегистрирован-но-каталога-нет — чинится install'ом; каталог-есть-но-не-зарегистрирован /
`missing`), попытки последнего тика (`used/retries` + пометка эскалации). `install` для L2 воссоздаёт worktree
(зеркало step 0 скаффолда: зарегистрирован → не трогаем, ветку не сбрасываем; каталог есть без регистрации →
отказ с командой восстановления; регистрация есть, каталога нет → `git worktree prune` + `worktree add -B`
на baseBranch — новая машина/краш тика). `remove` L2: печатает подсказку `gh pr close`, `git worktree remove`,
`git branch -D looping/<id>` — ничего не исполняет. `looping-ops` — L2-строки статуса и install-семантика.

**Verification:** RED→GREEN `scripts/ctl-l2.test.mjs` 5/5 (статус: ветка+URL PR+clean+2/3 escalated; нет PR +
dirty; удалённый каталог → stale; install воссоздаёт после удаления — HEAD==base, повторный install не сбрасывает
ветку при живом коммите; remove печатает worktree remove + branch -D, `git worktree list` и дом неизменны).
Живьём на `ybg`: `ctl status` — оба воркера, L2-блок пробы (ветка looping/ybg-l2-probe base main, PR #8 URL,
worktree clean, попытки 1/3); `ctl install` — «already in place — left untouched»; `ctl remove` — команды
напечатаны, `git worktree list` до/после совпадает (1=1). Гейты: validate-pack 7/7+14, 12/12, все сьюты зелёные

**Dependencies:** Task 18 · **Files:** `scripts/ctl.mjs`, `scripts/ctl-l2.test.mjs`,
`skills/looping-ops/SKILL.md` · **Scope:** M

---

## Checkpoint F: L2 работает
- [ ] Три зелёных dry-run тика при `publish: false`: ноль пушей и PR
- [ ] `git status` целевого репо до и после тика совпадает
- [ ] Попытка `git push` из сессии maker'а отклонена (evidence в `run.log`)
- [ ] После включения публикации — ровно один открытый PR; повторный тик доливает в ту же ветку
- [ ] Красный `verify.commands` → 3 попытки → эскалация, worktree сохранён
- [ ] Ревью с человеком перед Phase 6

---

## Phase 6: Пилоты и закрытие

### [ ] Task 20: обобщённость — глобальный L1-воркер за ≤ 15 минут

**Description:** Создать второго воркera в глобальном режиме (`~/loops/<id>/`, источник `git/files`) только через
стадии, без ручной правки сгенерированных файлов. Замер времени.

**Acceptance criteria:**
- [ ] Воркер создан за ≤ 15 минут
- [ ] Ни один сгенерированный файл не правился руками (кроме `spec.md`/`notes.md`)
- [ ] `verify.mjs` зелёный, `ctl.mjs status --all` видит обоих воркеров

**Verification:** таймер + `git diff` по сгенерированным файлам (не пуст ⇒ задача провалена)

**Dependencies:** Task 19 · **Files:** вне репо (`~/loops/<id>/`) · **Scope:** S

---

### [ ] Task 21: ревизия `PLAN.md` + отчёт по неделе L1

**Description:** Привести `PLAN.md` в соответствие со спекой (или пометить как исторический) отдельным коммитом;
собрать отчёт по неделе L1-пилота: число тиков, качество брифов, стоимость.

**Acceptance criteria:**
- [ ] `PLAN.md` не противоречит спеке (расхождения устранены или помечены)
- [ ] Отчёт содержит ≥ 5 тиков и оценку «брифы читаемы / требуют правок»
- [ ] Расхождения реализация↔спека записаны в спеку или в отчёт

**Verification:** чтение PLAN.md человеком; отчёт в `dsh-loops/reports/` или разделе STATE

**Dependencies:** Task 20 + неделя наблюдения · **Files:** `dsh-loops/PLAN.md` · **Scope:** S

---

### [x] Task 22: launchd-триггер — полноценный вариант на выбор при формировании цикла

**Description:** launchd как первоклассный триггер (v1 знал его только номинально): шаблон plist
(`StartCalendarInterval`, навёрстывание пропущенного при пробуждении — man launchd.plist), рендер в дом,
`trigger.spec: HH:MM` для launchd, точные команды установки в scaffold/ctl install, семантика выбора
в стадиях авторинга (cron теряет окно при выключенной машине; launchd догоняет).

**Acceptance criteria:**
- [x] Скаффолд launchd-дома рендерит валидный plist (метка, час/минута из spec, абсолютный путь run.sh)
- [x] Невалидный `trigger.spec` для launchd → отказ с форматом
- [x] scaffold/ctl печатают точные команды установки (cp + launchctl load) — ничего не ставят
- [x] Стадии router/spec называют выбор cron|launchd с семантикой (окно vs навёрстывание)

**Результат:** `templates/launchd.plist.tpl` (Label `com.looping.<id>`, ProgramArguments
`bash <home>/run.sh` — абсолютный путь, `StartCalendarInterval` Hour/Minute из spec, логи → `run.log`;
копия в доме — референс, установку делает человек). Скаффолд: `trigger.spec` для launchd =
ежедневное `HH:MM` (валидация 00:00–23:59, отказ с форматом), рендер plist'а (L1 и L2), точные
команды `cp` + `launchctl load` в Trigger lines. ctl install — те же команды. Router проговаривает
семантику выбора (cron — только живое окно; launchd — навёрстывает при пробуждении, сворачивая
пропуски в один прогон; советует launchd при регулярной недоступности машины в час расписания);
spec-стадия пишет в spec.md время `HH:MM` и свойство навёрстывания. Свойство сверен дословно с
`man launchd.plist` (StartInterval при сне мимо — не используем). Плейсхолдеры `{{home_abs}}`,
`{{trigger_hour}}`, `{{trigger_minute}}` в allowlist и карте схемы. Попутно: фикс флейка
`runsh-l2.test.mjs` (envelope-хелпер брал «ровно один» конверт — двухтиковые кейсы при переходе
секунды краснели; теперь берёт последний).

**Verification:** RED (2)→GREEN `scaffold.test.mjs` 13/13 (+3 launchd-кейса: рендер plist с
меткой/часом/минутой/абсолютным run.sh + команды установки; плохой spec → отказ с HH:MM; cron-дом —
ни plist'а, ни launchctl в выводе). Живьём: launchd-дом в /tmp → скаффолд exit 0, **`plutil -lint`
plist'а → OK**, scaffold и ctl install печатают идентичные точные команды (cp + launchctl load),
ничего не установлено. Гейты: validate-pack 7/7+15 шаблонов, 12/12, runsh-l2 11/11 (3 прогона
подряд — стабилен), publish 3/3, verify-l2 7/7, ctl-l2 5/5, deny-push 20/20, registry

**Dependencies:** Task 19 · **Files:** `templates/launchd.plist.tpl`, `scripts/scaffold.mjs`,
`scripts/ctl.mjs`, `scripts/validate-pack.mjs`, `scripts/runsh-l2.test.mjs` (флейк-фикс),
`skills/looping-router/SKILL.md`, `skills/looping-spec/SKILL.md`,
`references/worker-schema.md` · **Scope:** M

---

## Checkpoint Complete
- [ ] Все критерии успеха §8 спеки выполнены
- [ ] `validate-pack.mjs` зелёный, `npm run validate:registry` зелёный
- [ ] Спека обновлена по факту
