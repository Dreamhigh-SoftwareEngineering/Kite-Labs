"""순수 함수 (DB·HTTP 모름). 프론트 src/lib/{termCheck,diff,gold}.ts와 같은 규칙."""

import re
from dataclasses import dataclass, field


def normalize(s: str) -> str:
    return " ".join(s.split())


def is_disagree(texts: list[str]) -> bool:
    return len({normalize(t) for t in texts}) > 1


# ── 문장 분할 (BR-04, BR-05) ──
def split_lines(text: str) -> list[str]:
    text = text.removeprefix("﻿").replace("\r\n", "\n")
    return [line.strip() for line in text.split("\n") if line.strip()]


def long_lines(lines: list[str], limit: int) -> list[int]:
    return [i + 1 for i, line in enumerate(lines) if len(line) > limit]


# ── 용어 검사 (F-06, BR-09, BR-10) ──
@dataclass
class Term:
    source: str
    target: str
    forbidden: list[str] = field(default_factory=list)


@dataclass
class Violation:
    type: str  # MISSING / FORBIDDEN
    term: str
    target: str
    found: str | None = None
    phrase: str | None = None  # 용어집의 금지 표현 원형 (집계용)
    start: int | None = None
    end: int | None = None


def _phrase_re(phrase: str) -> re.Pattern:
    # 대소문자 무시, 단어 경계(글자·숫자), 뒤에 s/es/'s 허용, 단어 사이 공백 1개 이상
    body = r"\s+".join(re.escape(w) for w in phrase.split())
    return re.compile(rf"(?<![^\W_]){body}(?:es|s|'s)?(?![^\W_])", re.IGNORECASE)


def _find_all(text: str, phrase: str) -> list[tuple[int, int]]:
    return [(m.start(), m.end()) for m in _phrase_re(phrase).finditer(text)]


def find_source_terms(source: str, terms: list[Term]) -> list[Term]:
    """긴 용어부터, 이미 찾은 구간과 겹치는 짧은 용어는 건너뜀."""
    taken: list[tuple[int, int]] = []
    found: list[Term] = []
    for t in sorted(terms, key=lambda t: len(t.source), reverse=True):
        hit = False
        i = source.find(t.source)
        while i != -1:
            end = i + len(t.source)
            if not any(i < e and s < end for s, e in taken):
                taken.append((i, end))
                hit = True
            i = source.find(t.source, i + 1)
        if hit:
            found.append(t)
    return found


def check_sentence(source: str, translation: str, terms: list[Term]) -> list[Violation]:
    present = find_source_terms(source, terms)
    out: list[Violation] = []
    masked = translation
    for t in present:
        hits = _find_all(translation, t.target)
        if not hits:
            out.append(Violation("MISSING", t.source, t.target))
        for s, e in hits:
            masked = masked[:s] + " " * (e - s) + masked[e:]
    for t in present:
        for f in t.forbidden:
            for s, e in _find_all(masked, f):
                out.append(Violation("FORBIDDEN", t.source, t.target, translation[s:e], f, s, e))
    return out


def terms_from(content: dict) -> list[Term]:
    return [Term(t["source"], t["target"], list(t.get("forbidden", []))) for t in content.get("terms", [])]


# ── Gold 판정 (F-10) ──
def _gold_norm(s: str) -> str:
    return normalize(s).lower()


def judge_gold(error_a: str, error_b: str | None, demo_text: str | None, demo_verdict: dict | None, text: str) -> dict:
    t = _gold_norm(text)
    if t in {_gold_norm(error_a), _gold_norm(error_b or error_a)}:
        return {"method": "RULE", "verdict": "NOT_CORRECTED", "reasons": ["오류 삽입 번역을 그대로 제출했습니다."]}
    # shortcut: LLM 판정 대신 저장된 데모 판정만 사용. 판정 모델을 붙일 때 이 분기를 호출로 교체
    if demo_text and demo_verdict and t == _gold_norm(demo_text):
        return {"method": "LLM", "verdict": demo_verdict["verdict"], "reasons": demo_verdict["reasons"]}
    return {"method": "LLM", "verdict": "UNDETERMINED", "reasons": ["저장된 판정이 없습니다. 담당자가 직접 판정해 주세요."]}
