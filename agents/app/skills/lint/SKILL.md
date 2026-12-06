# Lint skill

Use this when generating or checking a diagnostic question.

## Read

1. Load remembered traits from `app.memory.question_traits`, grouped by `category`.
2. Load enabled rows from `generation_lints` (feedback the lint agent already saved).
3. Treat every `rule` as a hard constraint. Do not copy an old question to satisfy a rule.

## Categories

| Category | What it forbids or requires |
|----------|-----------------------------|
| `math.stem` | Asking for a mental strategy, an estimate, or a rounding method. The stem asks for the exact result. |
| `math.figure` | A vertical figure on anything other than two 3-digit add/sub integers. Area and perimeter use an area figure. |
| `math.coverage` | A G3/G4 math pack that skips the column item or the area item when those knowledge points exist. |

## Write

A new comment about a question trait becomes one lint row: `rule`, `category`, `scope`, `source=feedback`. The row is stored. The memory catalog stays the list of traits already decided in the product.
