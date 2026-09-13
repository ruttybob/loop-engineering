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
