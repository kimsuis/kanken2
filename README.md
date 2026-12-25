# 칸켄 2급

혼자 쓰는 한자 시험 공부 사이트. 디자인은 "답안지"(흰 종이·검은 괘선·빨간 채점).

- 데스크탑에서 열기: `open-local.bat`
- 비밀번호: `_build/KEY.txt` (커밋 안 함). 고친 뒤 `python _build/build.py`를 돌리면 새 비밀번호로 잠긴다
- 카드 원고: `_build/sample.py` → `build.py`가 한자 훈음(`+ 일본어__칸켄.apkg`), 같은 한자 단어(최종본 덱), 획순(KanjiVG)을 붙여 암호화 → `data/`
- 카드 `id`를 바꾸면 그 카드의 풀이 기록이 사라진다
- 풀이 기록은 기기 안(`kk2:v1`)에 있고, 설정에서 동기화를 켜면 내 GitHub 비밀 gist로 합쳐진다

획순 자료: [KanjiVG](https://kanjivg.tagaini.net/) (CC BY-SA 3.0)
