"""AC-06 (프론트 src/lib/termCheck.test.ts와 같은 사례)."""

from app.domain import Term, check_sentence

SOUL = Term("영혼각인", "Soul Mark", ["Spirit Seal"])
SRC = "그는 영혼각인을 새겼다"


def types(src: str, tr: str, terms=(SOUL,)) -> list[str]:
    return sorted(v.type for v in check_sentence(src, tr, list(terms)))


def test_ac_06_1_forbidden_expression_gives_missing_and_forbidden():
    assert types(SRC, "He carved a Spirit Seal.") == ["FORBIDDEN", "MISSING"]


def test_ac_06_2_approved_translation_no_violation():
    assert types(SRC, "He carved his Soul Mark.") == []


def test_ac_06_3_case_and_plural_allowed():
    assert types(SRC, "He carved two soul marks.") == []


def test_ac_06_4_source_without_term_not_checked():
    assert types("그는 검을 들었다", "He carved a Spirit Seal.") == []


def test_ac_06_5_mask_approved_span_before_forbidden_check():
    terms = [Term("영혼각인", "Soul Mark", ["Mark"])]
    assert types(SRC, "He carved his Soul Mark.", terms) == []
    assert types(SRC, "He carved a Mark.", terms) == ["FORBIDDEN", "MISSING"]


def test_ac_06_6_longest_source_term_wins():
    terms = [Term("각인", "Imprint", []), SOUL]
    assert types("영혼각인을 새겼다", "He carved a Soul Mark.", terms) == []
