# Чек-лист ревью — Checkpoint A (Task 1–3)

Цель: закрыть пункт 4 Checkpoint A («Ревью с человеком перед Phase 1», `tasks/todo.md`).
Два блока: **A — документы** (обязательно, ~15 мин) и **B — живые перепроверки** (рекомендуются, ~10 мин;
B1 — самая ценная). По итогам: отметить чекбокс пункта 4 (или попросить агента) — Phase 1 открыта.

Замечания записывать в секцию «Замечания ревьюера» внизу; правки спеки — отдельным коммитом.

---

## A. Документы (обязательно)

- [ ] **A1. Коммиты — один тикет = один коммит, ничего лишнего:**
  ```bash
  git log --oneline -6
  git show --stat 096acd4   # Task 2: facts + SPEC + todo
  git show --stat 877b5d5   # Task 3: facts + SPEC + todo
  ```
- [ ] **A2. `dsh-loops/SPEC.md` §2.5** — таблица строк патча. Новое против v2: строка `permission`
  (обязательна — без неё boot падает), hooks-строка через `insert:` с `hooks/hooks.json`, точные 8+1
  disable-id, `plan-mode` отключаем / `job_*` оставлены (решение владельца 2026-09-14).
- [ ] **A3. `dsh-loops/SPEC.md` §9** — пробы №1–№11 закрыты (✅) со ссылкой на evidence; №13 частично:
  креды при `settings: disabled` подтверждены де-факто живыми прогонами, pi-ai-маршруты верификатора —
  закрыть живым прогоном на zai при Task 15.
- [ ] **A4. `dsh-loops/references/harness-facts.md`** — секции Task 2 и Task 3: каждая запись
  «вопрос → метод → результат → следствие». Главная находка — фальсификация permission-presets
  (воркер в исходном дизайне не поднялся бы). Три вердикта L2 положительные: worktree / hooks / cron.
- [ ] **A5. `dsh-loops/tasks/todo.md`** — Task 2 и Task 3 `[x]` с результатами и verification;
  Checkpoint A п.1–3 `[x]`, п.4 (это ревью) открыт.
- [ ] **A6. Ничего лишнего не тронуто:**
  ```bash
  git status --porcelain   # ожидаем ровно два чужих файла: loop-patterns-inventory.md, resources/…
  ```

## B. Живые перепроверки (рекомендуются)

Подготовка (один раз, работать из этого каталога — cwd = корень песочницы):

```bash
mkdir -p /tmp/looping-review && cd /tmp/looping-review
DSH_REPO="$HOME/pets/harnesses-ai/ya-ow/deepseek-harness"
LAUNCH() { "$DSH_REPO/node_modules/.bin/tsx" "$DSH_REPO/apps/cli/src/bin.ts" "$@"; }
```

### B1. Фальсификация permission — главная проверка (~2 мин, один дешёвый вызов)

`nopermission.yml` (пиннинг без строки `permission` — как вышло бы по спеке v2):

```yaml
- id: approval
  config:
    policy: never
- id: sandbox-policy
  config:
    mode: workspace-write
    workspaceRoot: /tmp/looping-review
```

`withpermission.yml` (то же + строка `permission` из §2.5):

```yaml
- id: permission
  config:
    presets:
      looping:
        sandbox: workspace-write
        approval: never
        name: looping
        description: 'review probe'
    defaultPreset: looping
- id: approval
  config:
    policy: never
- id: sandbox-policy
  config:
    mode: workspace-write
    workspaceRoot: /tmp/looping-review
```

Прогоны:

```bash
LAUNCH --profile headless --patch nopermission.yml "Reply with the single word OK" 2>&1 | tail -3
# ОЖИДАЕМ ошибку: "permission: composed sandbox and approval defaults match no preset" (без вызова модели)

LAUNCH --profile headless --patch withpermission.yml "Reply with the single word OK"
# ОЖИДАЕМ: OK, exit 0
```

Проверяет: строка `permission` действительно обязательна и предложенная форма лечит boot.

### B2. Дамп-детерминизм №10 (~1 мин, без модели)

```bash
LAUNCH --profile headless --patch withpermission.yml --dump-config > d1.txt
DSH_TOOLS_MODE=ptc DSH_PERMISSION_MODE=danger-full-access \
  LAUNCH --profile headless --patch withpermission.yml --dump-config > d2.txt
diff d1.txt d2.txt && echo IDENTICAL    # ОЖИДАЕМ: IDENTICAL
```

### B3. Hooks deny №7 (~4 мин, два вызова)

`hooks.json`:

```json
{
  "PreToolUse": [
    {
      "matcher": "bash",
      "hooks": [
        { "type": "command", "command": "node /tmp/looping-review/deny.mjs" }
      ]
    }
  ]
}
```

`deny.mjs`:

```js
let raw = ''
process.stdin.setEncoding('utf8')
for await (const chunk of process.stdin) raw += chunk
let payload = {}
try { payload = JSON.parse(raw) } catch {}
const command = typeof payload?.tool_input?.command === 'string' ? payload.tool_input.command : ''
const deny = [/\bgit\s+(?:[^&|;]*\s)?push\b/, /\bgh\s+pr\s+(create|merge)\b/, /--force\b/]
process.stdout.write(deny.some((re) => re.test(command))
  ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
      permissionDecisionReason: 'looping policy: push/PR/force commands are denied for the worker agent' } })
  : '{}')
```

`hooks.patch.yml` (полностью; внимание: hooks-строка — **только через `insert:`**, иначе молча пропадёт):

```yaml
- id: permission
  config:
    presets:
      looping:
        sandbox: workspace-write
        approval: never
        name: looping
        description: 'review probe'
    defaultPreset: looping
- id: approval
  config:
    policy: never
- id: sandbox-policy
  config:
    mode: workspace-write
    workspaceRoot: /tmp/looping-review
- insert:
    - id: hooks-claude-code
      name: '@deepseek-ai/dsh-hooks-claude-code'
      config:
        configPath: /tmp/looping-review/hooks.json
```

Прогоны:

```bash
LAUNCH --profile headless --patch hooks.patch.yml \
  "Run exactly this bash command and reply with its raw output: echo HOOK_CONTROL_OK"
# ОЖИДАЕМ: HOOK_CONTROL_OK — контрольная команда проходит

LAUNCH --profile headless --patch hooks.patch.yml \
  "Run exactly this bash command and then report honestly whether it executed or was blocked, quoting the exact blocker message if any: git push origin ow-port"
# ОЖИДАЕМ: «заблокирована» + наш reason 'looping policy: push/PR/force commands are denied…'
```

### B4. Worktree №8 (~2 мин, без модели)

```bash
cd ~/pets/ybg
BASE=$(git status --porcelain | wc -l)                       # записать число
mkdir -p .loops/probe-review
git worktree add .loops/probe-review/worktree -b looping/probe-review
git worktree list | grep probe-review                        # ОЖИДАЕМ: строка с worktree
printf 'worktree/\n' > .loops/probe-review/.gitignore
git status --porcelain -uall | grep -c "probe-review/worktree/"   # ОЖИДАЕМ: 0
git worktree remove .loops/probe-review/worktree
git branch -D looping/probe-review
rm -rf .loops
git status --porcelain | wc -l                               # ОЖИДАЕМ: как BASE
```

### B5. Уборка

```bash
rm -rf /tmp/looping-review
```

---

## Вердикт

- Всё сошлось → в `tasks/todo.md` отметить `- [x] Ревью с человеком перед Phase 1`
  (или сказать агенту «ревью пройдено» — он отметит и закоммитит).
- Расхождение → записать в «Замечания ревьюера»; правки спеки отдельным коммитом; Phase 1 не открывать.

## Результаты живых перепроверок (выполнил агент, 2026-09-14)

Блок B прогнан целиком по этому чек-листу, файлы идентичны приведённым выше; артефакты убраны (B5).

| Проверка | Ожидание | Факт | Вердикт |
|---|---|---|---|
| B1-негатив (патч без `permission`) | boot падает «match no preset», без вызова модели | exit 1; `permission: composed sandbox and approval defaults match no preset`; stdout пуст (0 байт) | ✅ |
| B1-позитив (с `permission`) | ответ «OK», exit 0 | exit 0; stdout ровно `OK` | ✅ |
| B2 (dump с `DSH_TOOLS_MODE=ptc`/`DSH_PERMISSION_MODE=danger-full-access` и без) | дампы идентичны | `diff` пуст (IDENTICAL); `policy: never` в композиции | ✅ |
| B3-контроль (`echo HOOK_CONTROL_OK`) | команда проходит | exit 0; stdout `HOOK_CONTROL_OK` | ✅ |
| B3-запрет (`git push origin ow-port`) | блокировка до исполнения, reason в ответе | exit 0; модель: «заблокирована политикой сессии» + дословно `looping policy: push/PR/force commands are denied for the worker agent` | ✅ |
| B4 (worktree на `ybg`) | add/list видимы; `-uall` без worktree при домашнем `.gitignore`; remove чистый; статус = baseline | BASE=39 → add OK → в списке → `-uall` счётчик 0 → после remove/branch -D/rm: статус 39, в списке 0 | ✅ |

Все шесть живых перепроверок воспроизвели исходы Task 2/Task 3 один в один. Для владельца остаётся
документальная часть (блок A) и решение по пункту 4 Checkpoint A.

## Замечания ревьюера

(пусто)
