"""Turn on LangSmith tracing for ragas.evaluate().

Ragas records its judge calls when they go through LangChain and these
variables are set: LANGCHAIN_TRACING_V2, LANGCHAIN_API_KEY, LANGCHAIN_PROJECT.
LANGSMITH_API_KEY is copied into LANGCHAIN_API_KEY. Without a key, nothing is set.
"""

from __future__ import annotations

import os

DEFAULT_PROJECT = "maxailearning"
DEFAULT_ENDPOINT = "https://api.smith.langchain.com"
METRIC_NAMES = ("faithfulness", "context_recall", "answer_relevancy")


def tracing_env(source: dict | None = None) -> dict | None:
    source = os.environ if source is None else source
    key = str(source.get("LANGSMITH_API_KEY") or source.get("LANGCHAIN_API_KEY") or "").strip()
    if not key:
        return None
    project = str(
        source.get("LANGSMITH_PROJECT") or source.get("LANGCHAIN_PROJECT") or DEFAULT_PROJECT
    ).strip() or DEFAULT_PROJECT
    endpoint = str(
        source.get("LANGSMITH_ENDPOINT") or source.get("LANGCHAIN_ENDPOINT") or DEFAULT_ENDPOINT
    ).strip().rstrip("/") or DEFAULT_ENDPOINT
    return {
        "LANGSMITH_API_KEY": key,
        "LANGCHAIN_API_KEY": key,
        "LANGCHAIN_TRACING_V2": "true",
        "LANGSMITH_TRACING": "true",
        "LANGCHAIN_ENDPOINT": endpoint,
        "LANGSMITH_ENDPOINT": endpoint,
        "LANGCHAIN_PROJECT": project,
        "LANGSMITH_PROJECT": project,
    }


def configure_langsmith_tracing(source: dict | None = None) -> bool:
    updates = tracing_env(os.environ if source is None else source)
    if not updates:
        return False
    os.environ.update(updates)
    return True


def build_metrics():
    """Faithfulness, context recall, and answer relevancy.

    Fresh instances so one evaluation does not reuse another run's judge client.
    Faithfulness is the metric that asks the judge to split the answer into
    statements and then mark each statement as supported or not.
    """
    from ragas.metrics._answer_relevance import AnswerRelevancy
    from ragas.metrics._context_recall import ContextRecall
    from ragas.metrics._faithfulness import Faithfulness

    return [Faithfulness(), ContextRecall(), AnswerRelevancy()]


def build_langchain_judge(source: dict | None = None):
    """ChatOpenAI so each judge prompt is a LangChain run LangSmith can open."""
    source = os.environ if source is None else source
    from langchain_openai import ChatOpenAI, OpenAIEmbeddings

    model = str(source.get("RAGAS_JUDGE_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"
    embedding_model = str(source.get("RAGAS_EMBEDDING_MODEL") or "text-embedding-3-small").strip()
    llm = ChatOpenAI(model=model, temperature=0)
    embeddings = OpenAIEmbeddings(model=embedding_model)
    return llm, embeddings


def run_ragas_evaluate(rows: list[dict], *, llm, embeddings, show_progress: bool = False):
    """Run ragas.evaluate inside one LangSmith parent span when tracing is on."""
    from datasets import Dataset
    from ragas import evaluate

    dataset = Dataset.from_list(rows)
    metrics = build_metrics()

    def _call():
        return evaluate(
            dataset=dataset,
            metrics=metrics,
            llm=llm,
            embeddings=embeddings,
            show_progress=show_progress,
            raise_exceptions=False,
        )

    if os.environ.get("LANGCHAIN_TRACING_V2") == "true":
        from langsmith import traceable

        traced = traceable(name="ragas.evaluate", run_type="chain")(_call)
        return traced()
    return _call()
