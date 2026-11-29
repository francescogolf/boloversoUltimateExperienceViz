# VIZ — istruzioni per Claude

- La documentazione del progetto è in `GENIE/` (punto di partenza: `GENIE/INDEX.md`). Tenerla allineata al codice.
- Regole Git vincolanti: `GENIE/INDEX.md` § "Workflow Git". In breve:
  - test tutti verdi → commit senza chiedere;
  - rischio di breaking change → nuovo branch (`feature/`, `fix/`, `refactor/`, `exp/`), merge in `main` solo con test verdi;
  - committare spesso, un commit per ogni passo logico, messaggi descrittivi.
- Il deploy su Databricks è SEMPRE a carico dell'utente.
