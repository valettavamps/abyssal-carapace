# QA pack: AC-2d to AC-2h (Addendum D)

Soft-pass is forbidden. Pass only if every check holds on one merged `main` SHA.

| ID | Check | Proof | QA: pass only if |
|---|---|---|---|
| AC-2d | 10-trait genome | `API JSON` + `fixture id` | Every pilot's JSON has 10 traits valued 1–10, two gene copies per trait, its species signature, and at most one minor mutation of +1. |
| AC-2e | Hidden genes skip a generation | `fixture id` | A seeded 3-generation breeding fixture shows a recessive trait hidden in the child and showing in a grandchild. Over 10,000 seeded breedings, the observed rates are within ±2 points of the odds preview. |
| AC-2f | Odds preview | `screenshot` + `API JSON` | The preview shows each trait's range, the hidden-gene chance, the mutation chance, and the child's signature, and these match the server's odds JSON. |
| AC-2g | Signature and mutation limits | `fixture id` | Over 10,000 seeded breedings, 0 children carry another species' signature and 0 traits exceed 10. |
| AC-2h | Save migration | `API JSON` + `fixture id` | A pre-Addendum-D save migrates with 0 pilots lost, Harvest/Carapace/Pulse order kept, and 7 new traits at species baseline. A second run changes nothing. |

Fixture: `npm run fixture:breeding-depth` writes `/opt/cursor/artifacts/gate3-breeding-api-proof.json`.
