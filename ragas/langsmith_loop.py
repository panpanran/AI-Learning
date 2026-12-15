"""LangSmith dataset, Ragas evaluators, and regression comparison.

Dataset hosting, experiment comparison, and bad-case review stay in LangSmith.
Faithfulness, context recall, and answer relevancy stay in Ragas.

Commands:
  python langsmith_loop.py promote --input cases.jsonl [--force]
  python langsmith_loop.py experiment --prefix prompt-v2 [--predictions new.jsonl]
      [--baseline ragas/experiment_baseline.json] [--save-baseline ragas/experiment_baseline.json]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

from langsmith_tracing import METRIC_NAMES, configure_langsmith_tracing, tracing_env

DEFAULT_DATASET = "maxailearning-ragas"
DEFAULT_THRESHOLD = 0.5
DEFAULT_DROP = 0.05


def numeric_score(value):
    try:
        score = float(value)
    except (TypeError, ValueError):
        return None
    if score != score:
        return None
    return score


def as_contexts(value) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        text = value.strip()
        return [text] if text else []
    return [str(item) for item in list(value) if str(item).strip()]


def ragas_rows(rows: list[dict]) -> list[dict]:
    cleaned = []
    for row in rows:
        cleaned.append({
            "question": row.get("question") or "",
            "answer": row.get("answer") or "",
            "contexts": as_contexts(row.get("contexts")),
            "ground_truth": row.get("ground_truth") or row.get("reference") or "",
        })
    return cleaned


def example_key(row: dict) -> str:
    contexts = "\n".join(as_contexts(row.get("contexts")))
    raw = f"{row.get('question') or ''}\n{contexts}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:20]


def dataset_example(row: dict, reason: str) -> dict:
    key = example_key(row)
    metadata = {
        "example_key": key,
        "reason": row.get("reason") or reason,
        "source": "maxailearning",
    }
    if row.get("knowledge_point_id") is not None:
        metadata["knowledge_point_id"] = row.get("knowledge_point_id")
    if row.get("category"):
        metadata["category"] = str(row["category"])[:64]
    if row.get("comment"):
        metadata["comment"] = str(row["comment"])[:500]
    for name in METRIC_NAMES:
        value = numeric_score(row.get(name))
        if value is not None:
            metadata[name] = value
    return {
        "inputs": {
            "example_key": key,
            "question": row.get("question") or "",
            "contexts": as_contexts(row.get("contexts")),
            "answer": row.get("answer") or "",
        },
        "outputs": {
            "ground_truth": row.get("ground_truth") or row.get("reference") or "",
        },
        "metadata": metadata,
    }


def low_score_names(row: dict, threshold: float) -> list[str]:
    found = []
    for name in METRIC_NAMES:
        value = numeric_score(row.get(name))
        if value is not None and value < threshold:
            found.append(name)
    return found


def select_rows(rows: list[dict], *, threshold: float, force: bool) -> list[dict]:
    selected = []
    for row in rows:
        if not str(row.get("question") or "").strip():
            continue
        if force or low_score_names(row, threshold):
            selected.append(row)
    return selected


def dataset_name(source: dict | None = None) -> str:
    source = os.environ if source is None else source
    name = str(source.get("LANGSMITH_DATASET") or DEFAULT_DATASET).strip()
    return name or DEFAULT_DATASET


def score_threshold(source: dict | None = None) -> float:
    source = os.environ if source is None else source
    return numeric_score(source.get("RAGAS_LOW_SCORE")) or DEFAULT_THRESHOLD


def ensure_dataset(client, name: str):
    try:
        return client.read_dataset(dataset_name=name)
    except Exception as exc:
        missing = exc.__class__.__name__ in {"LangSmithNotFoundError", "NotFoundError"}
        if not missing and "not found" not in str(exc).lower():
            raise
        return client.create_dataset(
            dataset_name=name,
            description=(
                "Max AI Learning gold set: question, knowledge-point context, "
                "captured answer, and reference explanation for Ragas."
            ),
        )


def existing_example_keys(client, dataset_id) -> set[str]:
    keys = set()
    for example in client.list_examples(dataset_id=dataset_id):
        metadata = getattr(example, "metadata", None) or {}
        inputs = getattr(example, "inputs", None) or {}
        key = metadata.get("example_key") or inputs.get("example_key")
        if key:
            keys.add(str(key))
    return keys


def promote_rows(rows: list[dict], *, reason: str = "low_score", force: bool = False,
                 threshold: float | None = None, client=None, dataset: str | None = None) -> dict:
    """Add low-score or flagged rows to the LangSmith dataset. No-op without a key."""
    if client is None and tracing_env() is None:
        return {"added": 0, "skipped": 0, "reason": "disabled"}
    if client is None:
        configure_langsmith_tracing()
        from langsmith import Client
        client = Client()

    name = dataset or dataset_name()
    cutoff = DEFAULT_THRESHOLD if threshold is None else threshold
    chosen = select_rows(rows, threshold=cutoff, force=force)
    if not chosen:
        return {"added": 0, "skipped": 0, "dataset": name, "reason": "none"}

    stored = ensure_dataset(client, name)
    dataset_id = stored.id
    known = existing_example_keys(client, dataset_id)
    fresh = []
    skipped = 0
    for row in chosen:
        low = low_score_names(row, cutoff)
        row_reason = reason
        if low and not row.get("reason"):
            row_reason = "low_" + "_".join(low)
        example = dataset_example(row, row_reason)
        key = example["metadata"]["example_key"]
        if key in known:
            skipped += 1
            continue
        known.add(key)
        fresh.append(example)
    if fresh:
        client.create_examples(dataset_id=dataset_id, examples=fresh)
    return {"added": len(fresh), "skipped": skipped, "dataset": name}


def replay_target(inputs: dict, overrides: dict | None = None) -> dict:
    """Return the answer and contexts the Ragas evaluators should score.

    overrides maps example_key to a new answer after a prompt or retrieval change,
    so a second experiment can be compared with the first in LangSmith.
    """
    overrides = overrides or {}
    key = str((inputs or {}).get("example_key") or "")
    override = overrides.get(key) or {}
    answer = override.get("answer", (inputs or {}).get("answer") or "")
    contexts = override.get("contexts", (inputs or {}).get("contexts") or [])
    return {"answer": answer, "contexts": as_contexts(contexts)}


def load_prediction_overrides(path: Path) -> dict:
    overrides = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        text = line.strip()
        if not text:
            continue
        row = json.loads(text)
        key = str(row.get("example_key") or example_key(row))
        item = {}
        if row.get("answer") is not None:
            item["answer"] = row.get("answer")
        if row.get("contexts") is not None:
            item["contexts"] = as_contexts(row.get("contexts"))
        overrides[key] = item
    return overrides


def ragas_evaluator(score_row):
    """Custom LangSmith evaluator. One call runs the three Ragas metrics."""

    def evaluator(run, example):
        inputs = getattr(example, "inputs", None) or {}
        outputs = getattr(run, "outputs", None) or {}
        reference_outputs = getattr(example, "outputs", None) or {}
        row = {
            "question": inputs.get("question") or "",
            "answer": outputs.get("answer") if outputs.get("answer") is not None else (inputs.get("answer") or ""),
            "contexts": outputs.get("contexts") or inputs.get("contexts") or [],
            "ground_truth": reference_outputs.get("ground_truth") or reference_outputs.get("reference") or "",
        }
        scored = score_row(row)
        results = []
        for name in METRIC_NAMES:
            value = numeric_score(scored.get(name) if isinstance(scored, dict) else None)
            if value is None:
                continue
            results.append({"key": name, "score": value})
        return {"results": results}

    return evaluator


def score_with_ragas(row: dict) -> dict:
    from langsmith_tracing import build_langchain_judge, run_ragas_evaluate

    llm, embeddings = build_langchain_judge()
    result = run_ragas_evaluate(ragas_rows([row]), llm=llm, embeddings=embeddings, show_progress=False)
    records = result.to_pandas().to_dict(orient="records")
    return records[0] if records else {}


def feedback_items(evaluation):
    if evaluation is None:
        return
    if isinstance(evaluation, dict):
        items = evaluation.get("results") or []
    else:
        items = getattr(evaluation, "results", None) or []
    for item in items:
        if isinstance(item, dict):
            yield item
        else:
            yield {"key": getattr(item, "key", None), "score": getattr(item, "score", None)}


def iter_feedback(results):
    if hasattr(results, "get_results"):
        for row in results.get_results():
            yield from feedback_items(getattr(row, "evaluation_results", None))
        return
    for row in results or []:
        if isinstance(row, dict):
            yield from feedback_items(row.get("evaluation_results"))
        else:
            yield from feedback_items(getattr(row, "evaluation_results", None))


def mean_scores(items) -> dict:
    buckets: dict[str, list[float]] = {}
    for item in items:
        key = item.get("key")
        value = numeric_score(item.get("score"))
        if not key or value is None:
            continue
        buckets.setdefault(str(key), []).append(value)
    return {key: round(sum(values) / len(values), 4) for key, values in buckets.items()}


def dropped_metrics(previous: dict, current: dict, tolerance: float = DEFAULT_DROP) -> list[dict]:
    drops = []
    for key, prev in (previous or {}).items():
        before = numeric_score(prev)
        after = numeric_score((current or {}).get(key))
        if before is None or after is None:
            continue
        if after < before - tolerance:
            drops.append({
                "metric": key,
                "previous": round(before, 4),
                "current": round(after, 4),
            })
    return drops


def run_experiment(*, dataset: str, prefix: str, overrides: dict | None = None,
                   evaluate_fn=None, score_row=None, client=None) -> dict:
    configure_langsmith_tracing()
    if evaluate_fn is None:
        from langsmith.evaluation import evaluate as default_evaluate
        evaluate_fn = default_evaluate
    if score_row is None:
        score_row = score_with_ragas
    target = lambda inputs: replay_target(inputs, overrides)
    results = evaluate_fn(
        target,
        data=dataset,
        evaluators=[ragas_evaluator(score_row)],
        experiment_prefix=prefix,
        description="Ragas faithfulness, context recall, and answer relevancy.",
        client=client,
        metadata={
            "source": "maxailearning",
            "judge_model": os.getenv("RAGAS_JUDGE_MODEL", "gpt-4o-mini"),
        },
    )
    current = mean_scores(list(iter_feedback(results)))
    return {"dataset": dataset, "prefix": prefix, "means": current, "results": results}


def _read_jsonl(path: Path) -> list[dict]:
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        text = line.strip()
        if text:
            rows.append(json.loads(text))
    return rows


def load_env() -> None:
    from dotenv import load_dotenv

    here = Path(__file__).resolve().parent
    candidates = [
        Path(os.getenv("DOTENV_PATH", "")),
        here.parent.parent / ".env.local",
        here / ".env",
    ]
    for path in candidates:
        if path and path.exists():
            load_dotenv(path, override=False)
    load_dotenv(override=False)


def main() -> None:
    load_env()
    parser = argparse.ArgumentParser(description="LangSmith dataset and Ragas experiments")
    sub = parser.add_subparsers(dest="command", required=True)

    promote = sub.add_parser("promote", help="Add rows to the LangSmith dataset")
    promote.add_argument("--input", required=True)
    promote.add_argument("--reason", default="low_score")
    promote.add_argument("--force", action="store_true")
    promote.add_argument("--threshold", type=float, default=None)

    experiment = sub.add_parser("experiment", help="Score the dataset with Ragas evaluators")
    experiment.add_argument("--dataset", default=None)
    experiment.add_argument("--prefix", default="maxai-ragas")
    experiment.add_argument("--predictions", default=None, help="JSONL of new answers keyed by example_key")
    experiment.add_argument("--baseline", default=None, help="Previous means JSON. Exit 1 if a metric drops.")
    experiment.add_argument("--save-baseline", default=None)
    experiment.add_argument("--drop", type=float, default=DEFAULT_DROP)

    args = parser.parse_args()
    if args.command == "promote":
        rows = _read_jsonl(Path(args.input))
        report = promote_rows(
            rows,
            reason=args.reason,
            force=args.force,
            threshold=args.threshold if args.threshold is not None else score_threshold(),
        )
        print(json.dumps(report, ensure_ascii=False))
        return

    if tracing_env() is None:
        raise SystemExit("LANGSMITH_API_KEY is required for a Ragas experiment")
    overrides = {}
    if args.predictions:
        overrides = load_prediction_overrides(Path(args.predictions))
    name = args.dataset or dataset_name()
    report = run_experiment(dataset=name, prefix=args.prefix, overrides=overrides)
    printable = {"dataset": report["dataset"], "prefix": report["prefix"], "means": report["means"]}
    if args.baseline:
        previous = json.loads(Path(args.baseline).read_text(encoding="utf-8"))
        previous_means = previous.get("means") if isinstance(previous, dict) else previous
        drops = dropped_metrics(previous_means or {}, report["means"], args.drop)
        printable["drops"] = drops
        print(json.dumps(printable, ensure_ascii=False, indent=2))
        if args.save_baseline:
            Path(args.save_baseline).write_text(
                json.dumps({"means": report["means"]}, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
        if drops:
            raise SystemExit(1)
        return
    print(json.dumps(printable, ensure_ascii=False, indent=2))
    if args.save_baseline:
        Path(args.save_baseline).write_text(
            json.dumps({"means": report["means"]}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


if __name__ == "__main__":
    main()
