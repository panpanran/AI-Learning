import unittest
from types import SimpleNamespace

from langsmith_loop import (
    dataset_example,
    dropped_metrics,
    ensure_dataset,
    example_key,
    low_score_names,
    mean_scores,
    promote_rows,
    ragas_evaluator,
    replay_target,
    select_rows,
)
from langsmith_tracing import METRIC_NAMES, build_metrics, tracing_env


class TracingEnvTest(unittest.TestCase):
    def test_disabled_without_key(self):
        self.assertIsNone(tracing_env({}))

    def test_copies_langsmith_key_into_langchain_tracing(self):
        env = tracing_env({
            "LANGSMITH_API_KEY": "ls-test",
            "LANGSMITH_PROJECT": "maxai-test",
        })
        self.assertEqual(env["LANGCHAIN_API_KEY"], "ls-test")
        self.assertEqual(env["LANGCHAIN_TRACING_V2"], "true")
        self.assertEqual(env["LANGSMITH_TRACING"], "true")
        self.assertEqual(env["LANGCHAIN_PROJECT"], "maxai-test")
        self.assertEqual(env["LANGCHAIN_ENDPOINT"], "https://api.smith.langchain.com")


class DatasetSelectionTest(unittest.TestCase):
    def test_low_score_selects_faithfulness_only(self):
        rows = [
            {"question": "ok", "faithfulness": 0.9, "context_recall": 0.8, "answer_relevancy": 0.7},
            {"question": "bad", "faithfulness": 0.2, "context_recall": 0.9, "answer_relevancy": 0.9},
            {"question": "", "faithfulness": 0.0},
        ]
        chosen = select_rows(rows, threshold=0.5, force=False)
        self.assertEqual([row["question"] for row in chosen], ["bad"])
        self.assertEqual(low_score_names(rows[1], 0.5), ["faithfulness"])

    def test_example_keeps_question_context_and_reference(self):
        row = {
            "question": "How many sides?",
            "answer": "4",
            "contexts": ["A square has 4 sides."],
            "ground_truth": "4 sides",
            "reason": "user_feedback",
            "comment": "the picture is wrong",
        }
        example = dataset_example(row, "user_feedback")
        self.assertEqual(example["inputs"]["question"], "How many sides?")
        self.assertEqual(example["inputs"]["contexts"], ["A square has 4 sides."])
        self.assertEqual(example["outputs"]["ground_truth"], "4 sides")
        self.assertEqual(example["metadata"]["example_key"], example_key(row))
        self.assertEqual(example["metadata"]["comment"], "the picture is wrong")

    def test_promote_skips_existing_key(self):
        row = {
            "question": "How many sides?",
            "answer": "4",
            "contexts": ["A square has 4 sides."],
            "ground_truth": "4 sides",
            "faithfulness": 0.1,
        }

        class FakeClient:
            def __init__(self):
                self.created = []

            def read_dataset(self, dataset_name):
                raise RuntimeError(f"dataset {dataset_name} not found")

            def create_dataset(self, dataset_name, description=""):
                return SimpleNamespace(id="ds-1", name=dataset_name)

            def list_examples(self, dataset_id):
                key = example_key(row)
                return [SimpleNamespace(metadata={"example_key": key}, inputs={})]

            def create_examples(self, dataset_id, examples):
                self.created.extend(examples)

        client = FakeClient()
        report = promote_rows([row], client=client, dataset="maxailearning-ragas", threshold=0.5)
        self.assertEqual(report["added"], 0)
        self.assertEqual(report["skipped"], 1)
        self.assertEqual(client.created, [])


class ExperimentTest(unittest.TestCase):
    def test_replay_target_uses_new_answer_for_the_same_case(self):
        inputs = {
            "example_key": "abc",
            "question": "Q",
            "answer": "old",
            "contexts": ["kp"],
        }
        replayed = replay_target(inputs, {"abc": {"answer": "new"}})
        self.assertEqual(replayed["answer"], "new")
        self.assertEqual(replayed["contexts"], ["kp"])

    def test_evaluator_returns_the_three_ragas_metrics(self):
        def score_row(row):
            self.assertEqual(row["question"], "Q")
            self.assertEqual(row["answer"], "A")
            self.assertEqual(row["ground_truth"], "ref")
            return {"faithfulness": 0.4, "context_recall": 0.5, "answer_relevancy": 0.6, "note": "skip"}

        evaluator = ragas_evaluator(score_row)
        result = evaluator(
            SimpleNamespace(outputs={"answer": "A", "contexts": ["kp"]}),
            SimpleNamespace(inputs={"question": "Q", "contexts": ["kp"]}, outputs={"ground_truth": "ref"}),
        )
        self.assertEqual(
            [item["key"] for item in result["results"]],
            list(METRIC_NAMES),
        )

    def test_drop_is_a_lower_mean(self):
        drops = dropped_metrics(
            {"faithfulness": 0.9, "answer_relevancy": 0.8},
            {"faithfulness": 0.7, "answer_relevancy": 0.79},
            tolerance=0.05,
        )
        self.assertEqual(drops, [{
            "metric": "faithfulness",
            "previous": 0.9,
            "current": 0.7,
        }])
        self.assertEqual(mean_scores([
            {"key": "faithfulness", "score": 0.5},
            {"key": "faithfulness", "score": 1},
        ]), {"faithfulness": 0.75})


class MetricSuiteTest(unittest.TestCase):
    def test_metric_names_match_the_judge_suite(self):
        names = [metric.name for metric in build_metrics()]
        self.assertEqual(names, list(METRIC_NAMES))


if __name__ == "__main__":
    unittest.main()
