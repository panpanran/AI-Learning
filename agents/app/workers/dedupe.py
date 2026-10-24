from __future__ import annotations

import hashlib
import json
from typing import Any

from app.samples import extract_bilingual_options, normalize_text


def compute_content_options_hash(
    content_en: str,
    options_en: list[str],
    *,
    question_type: str = "mcq",
    answer_en: str = "",
) -> str:
    qtype = (question_type or "mcq").lower()
    if qtype == "grid_in":
        payload = json.dumps(
            {
                "content_en": normalize_text(content_en),
                "answer_en": normalize_text(answer_en),
                "type": "grid_in",
            },
            ensure_ascii=False,
        )
    else:
        payload = json.dumps(
            {"content_en": normalize_text(content_en), "options": [normalize_text(x) for x in options_en]},
            ensure_ascii=False,
        )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def ensure_content_hash(question: dict[str, Any]) -> dict[str, Any]:
    if question.get("content_options_hash"):
        return question
    question = dict(question)
    qtype = str(question.get("type") or question.get("question_type") or "mcq").lower()
    if qtype == "grid_in":
        question["content_options_hash"] = compute_content_options_hash(
            question.get("content_en") or "",
            [],
            question_type="grid_in",
            answer_en=str(question.get("answer_en") or ""),
        )
        return question
    bilingual = extract_bilingual_options(question.get("options"))
    if not bilingual:
        return question
    question["content_options_hash"] = compute_content_options_hash(
        question.get("content_en") or "", bilingual["en"]
    )
    return question


def normalize_metadata(metadata: Any) -> dict[str, Any] | None:
    if isinstance(metadata, str):
        try:
            metadata = json.loads(metadata)
        except json.JSONDecodeError:
            return None
    if not isinstance(metadata, dict):
        return None
    t = str(metadata.get("type") or "").strip()
    nums_raw = metadata.get("nums")
    nums: list[float] = []
    if isinstance(nums_raw, list):
        for x in nums_raw:
            try:
                n = float(x)
            except (TypeError, ValueError):
                continue
            if n == n:  # not NaN
                nums.append(n)
    ctx = metadata.get("context")
    ctx_s = None if ctx is None else str(ctx).strip() or None
    if t and nums:
        return {"type": t, "nums": nums, "context": ctx_s, "word": metadata.get("word")}
    out = {str(k): v for k, v in metadata.items() if k}
    return out or None


def compute_metadata_structural_key(metadata: Any) -> str | None:
    """Collapse paraphrases that share the same math type + numbers (e.g. 299+501)."""
    m = normalize_metadata(metadata)
    if not m:
        return None
    t = str(m.get("type") or "").strip().lower()
    if not t:
        return None
    nums = m.get("nums")
    if isinstance(nums, list) and nums:
        sorted_nums = sorted(float(x) for x in nums)
        # Prefer ints when whole numbers for stable keys like addition|299,501
        parts = [str(int(n)) if float(n).is_integer() else str(n) for n in sorted_nums]
        return f"{t}|{','.join(parts)}"
    if t == "vocabulary" and m.get("word") is not None:
        w = str(m.get("word") or "").strip().lower()
        return f"{t}|{w}" if w else None
    return None


def unique_by_hash(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for q in questions:
        q2 = ensure_content_hash(dict(q))
        h = q2.get("content_options_hash")
        if not h or h in seen:
            continue
        seen.add(h)
        out.append(q2)
    return out


def dedupe_questions(
    questions: list[dict[str, Any]],
    *,
    existing_hashes: set[str] | None = None,
    db_hashes: set[str] | None = None,
    existing_structural_keys: set[str] | None = None,
    db_structural_keys: set[str] | None = None,
) -> dict[str, Any]:
    """Hash + structural (type+nums) dedupe."""
    existing = existing_hashes or set()
    in_db = db_hashes or set()
    struct_seen = set(existing_structural_keys or set())
    struct_db = db_structural_keys or set()
    accepted: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []

    for q in unique_by_hash(questions):
        h = q.get("content_options_hash")
        if not h:
            rejected.append({**q, "reject_reason": "missing_hash"})
            continue
        if h in existing:
            rejected.append({**q, "reject_reason": "duplicate_in_batch"})
            continue
        if h in in_db:
            rejected.append({**q, "reject_reason": "duplicate_in_db"})
            continue

        sk = compute_metadata_structural_key(q.get("metadata"))
        if sk and sk in struct_seen:
            rejected.append({**q, "reject_reason": "structural_duplicate_in_batch"})
            continue
        if sk and sk in struct_db:
            rejected.append({**q, "reject_reason": "structural_duplicate_in_db"})
            continue

        existing.add(h)
        if sk:
            struct_seen.add(sk)
        accepted.append(q)

    return {
        "accepted": accepted,
        "rejected": rejected,
        "need_regenerate": max(0, len(rejected)),
    }
