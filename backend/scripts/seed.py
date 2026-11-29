"""사용법 (backend 폴더에서): python -m scripts.seed --stage start|review"""

import argparse

from app.seed import reset

if __name__ == "__main__":
    p = argparse.ArgumentParser(description="데모 DB를 지우고 다시 만든다")
    p.add_argument("--stage", choices=["start", "review"], required=True,
                   help="start = 계정만 (작품 없음), review = 검수 단계 (A·C 승인, B 작성 중)")
    stage = p.parse_args().stage
    reset(stage)
    print(f"시드 완료: {stage}")
