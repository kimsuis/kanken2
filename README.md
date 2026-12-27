# 칸켄 2급

혼자 쓰는 한자 시험 공부 사이트. 디자인은 "답안지"(흰 종이·검은 괘선·빨간 채점).

- 데스크탑에서 열기: `open-local.bat`
- 비밀번호: `_build/KEY.txt` (커밋 안 함). 고친 뒤 `python _build/build.py`를 돌리면 새 비밀번호로 잠긴다
- 카드 만들기 (전부 `_build/`, 커밋 안 함)
  1. `make_src.py`, `make_onkun.py`: 교재 덱과 상용한자표에서 원본을 뽑아 `src/`에 묶음으로 나눈다. `fix_src.py`가 스캔 오류를 고친다
  2. `run.py`: Astra가 원고(draft) → 다른 계정 Astra가 검수(review) → Opus가 판정(judge) → 한 번 더(review2, judge2). 지침은 `guide.py`, 자동 검사는 `check.py`
  3. `cards.py`: 원고를 카드로 바꾼다. 직접 고칠 것은 `HAND`에 적는다
  4. `build.py`: 한자 훈음(`+ 일본어__칸켄.apkg`), 같은 한자 단어, 획순(KanjiVG)을 붙여 암호화 → `data/`
- 카드 `id`를 바꾸면 그 카드의 풀이 기록이 사라진다
- 풀이 기록은 기기 안(`kk2:v1`)에 있고, 설정에서 동기화를 켜면 내 GitHub 비밀 gist로 합쳐진다

획순 자료: [KanjiVG](https://kanjivg.tagaini.net/) (CC BY-SA 3.0)
