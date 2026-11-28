# Flagsmith CLI v2.0.0 cheatsheet (verified from source)

Source: `Flagsmith/flagsmith-cli@main`: `README.md` and `internal/cmd/{feature,flag_update,segment,evaluate,api,root,context,resolve,prompts}.go`.

**Install.** Use `brew install Flagsmith/tap/flagsmith`, `curl -fsSL https://get.flagsmith.com | sh` or `npm i -g @flagsmith/cli`.

**Context.** Pass `--project/-p` (env `FLAGSMITH_PROJECT`) and `--environment/-e` (env `FLAGSMITH_ENVIRONMENT`, the client-side key), or run `flagsmith init`.
- Credentials come from `FLAGSMITH_API_KEY` (Admin) or `FLAGSMITH_ENVIRONMENT_KEY` (SDK).
- The scripts map the contract's `FLAGSMITH_PROJECT_ID` to `FLAGSMITH_PROJECT`.

**Global flags.** `--json`, `--jq <expr>` (implies `--json`), `--yes` (confirms prompts), `--no-input`. Without a TTY, a confirmation needs `--yes` (`prompts.go confirmOrYes`).

```bash
# flag + keyed variants (bug #126: --variants drops keys; bug #125: never `variant update`)
flagsmith feature create review_summary_label --value no_label --enabled --description "..."
flagsmith feature variant add review_summary_label --value ai_label --key ai_label --weight 0
flagsmith feature get review_summary_label --jq '.variants[] | {id,key,weight}'

# segment (rules: one top-level rule of sub-rules holding conditions; max 2 levels)
flagsmith segment create review_summary_label-region-eu \
  --rules '{"type":"ALL","rules":[{"type":"ANY","conditions":[{"property":"region","operator":"EQUAL","value":"EU"}]}]}'

# segment override: creates it if missing (starts from env default, appended at lowest priority);
# --weight <key|id>=<pct>, repeatable or comma-separated; prompts -> --yes
flagsmith flag update review_summary_label --segment review_summary_label-region-eu --enable \
  --weight ai_label=0,ai_label_verified=100 --yes
flagsmith flag list --feature review_summary_label          # segment overrides in priority order
flagsmith flag delete review_summary_label --segment <id|name> --yes   # roll back an override

# verify what an SDK resolves (transient identity, traits overlaid)
flagsmith evaluate review_summary_label --identity verify_1 --trait region=EU --jq .value
flagsmith eval review_summary_label --test       # exit!=0 only if the flag is DISABLED

# archive (no prompt — gate it yourself)
flagsmith feature update review_summary_label --archive

# raw API with CLI creds
flagsmith api api/v1/environments/$ENV/experiments/ -X POST --input - < body.json
flagsmith api api/v1/environments/$ENV/experiments/3/results/ --jq '.results.payload.srm_p_value'
```

**JSON shapes.**
- `feature get --json` returns `{id,name,type,default_value,enabled,variants:[{id,value,weight,key}]}`.
- `evaluate <f> --json` returns `{name,enabled,value,reason,variant}`.
- `environment get <key> --json` returns `{id,name,api_key,project,...}`.
