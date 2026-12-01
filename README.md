# BIGYO

A/B 카드를 스와이프로 고르고, 선택 결과와 포인트를 비교하는 웹 앱입니다.
HTML/CSS/JavaScript 화면과 FastAPI API, SQLite 데이터베이스로 구성했습니다.

## 평가자를 위한 3분 데모

1. 아래 **실행** 절차로 서버를 시작합니다. 로컬 실행과 테스트에는 로그인·유료 API·인증키가 필요 없습니다.
2. 브라우저에서 카드를 한 번 선택합니다. 1,000P에서 1,020P로 바뀌고 A/B 비율이 나타납니다(보너스 없는 새 세션). 내역을 열고 새로고침해 기록이 유지되는지 확인합니다.
3. 포인트 페이지에서 초대 링크를 복사해 **다른 브라우저의 새 세션**으로 엽니다. 친구가 첫 카드를 고른 뒤 원래 브라우저로 돌아가 새로고침하면 5분간 카드당 30P로 표시됩니다. 현금 출금은 구현 범위가 아닙니다.

### 어떤 DB인가요?

기말 서비스의 원장은 **SQLite**입니다. 앱이 Google Sheets에 투표를 기록하지 않습니다. 제출용 시트는 **중간 버전의 맞춤 비교 요청 버튼 실험**을 검산하기 위한 공개용 집계본입니다. 원본 방문 로그, 운영 DB, 세션 정보는 제출하지 않습니다. 2/61(3.28%), 단측 정확 이항검정 p=0.0491입니다. 로그 순서를 요구하면 2/60, p=0.0530으로 결론이 달라집니다. 반복 조회한 탐색 결과이며 기말 카드 수요나 수익성의 증거가 아닙니다.

집계에서 이항검정을 다시 계산하려면 Node.js 22 이상에서 다음 명령을 실행합니다.

```sh
node evaluation/BIGYO-reproduce.mjs --check evaluation/BIGYO-aggregate.csv
```

기말 DB의 **별도 기술 통계**가 필요하면 완료된 독립 SQLite 백업을 대상으로 `python3 export_final_summary.py --db /path/to/backup.sqlite3`를 실행합니다. 데모 계정을 제외한 계정 수, 보존된 투표가 있는 계정 수, 보존 투표 수만 출력합니다. QA는 구분할 수 없고 초기화 시 투표가 삭제되므로 첫 투표 전환율로 해석하지 않습니다.

## 주요 기능

- 1,000개 밸런스 게임 카드, 사용자별 무작위 순서, 패스와 선택 기록 유지
- 왼쪽 A / 오른쪽 B 스와이프와 버튼 선택, 2초 결과 표시 및 다음 카드 전환
- 카드당 20P 적립, 중복 적립 방지, 포인트 내역과 누적 적립 리더보드
- 초대 링크 복사: 처음 방문한 친구가 첫 카드를 고르면 초대한 사람에게 5분간 카드당 10P 추가
- 출금 페이지: 신청 버튼을 누르면 추후 지원 예정 안내 표시, 포인트 차감·신청 저장 없음

**출금 신청은 추후 지원 예정이며, 현재 현금 지급과 광고 정산은 연결되어 있지 않습니다.**
기존 신청 기록은 보존하며 `received` 상태는 지급 완료를 의미하지 않습니다. 실제 계좌 정보는 수집하지 않습니다.
초대는 브라우저별 익명 세션을 기준으로 하므로 계정 인증·부정 가입 방지까지 구현한 상태는 아닙니다.

## 실행

Python 3.14 환경에서 검증했습니다.

```sh
git clone --branch final-submission https://github.com/iamabluetiger/BIGYO.git
cd BIGYO
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
./start.sh
```

<http://127.0.0.1:8767/>에서 접속할 수 있습니다. 서버를 종료하려면 Ctrl+C를 누르세요.
`index.html`을 파일로 직접 열면 로컬 저장 모드로 실행되며, 서버의 집계나 초대 기능은 연결되지 않습니다.

### Windows (PowerShell)

```powershell
py -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn server:app --host 127.0.0.1 --port 8767
```

서버 확인: <http://127.0.0.1:8767/api/health> (정상: ok=true, questions=1000, payoutsEnabled=false). 8767 포트를 이미 사용한다면 새 프로세스를 하나 더 띄우지 말고 기존 서버를 확인하거나 다른 포트를 지정하세요.

## Netlify에 기말 프런트 배포

브라우저 → Netlify의 정적 화면 + 같은 출처의 `/api/*` 함수 → HTTPS 백엔드(ngrok 또는 상시 서버) → FastAPI → 영구 저장소의 SQLite 순서입니다. 브라우저가 다른 도메인의 쿠키에 의존하지 않습니다. 중간 사이트는 별도 프로젝트로 유지합니다.

1. 이 저장소에서 `netlify.toml`이 들어 있는 브랜치를 Netlify의 **새 프로젝트**로 연결합니다. 루트 기준 빌드 명령은 `node scripts/build-site.mjs`, 게시 폴더는 `dist`, Functions 폴더는 `netlify/functions`입니다. Git 연결 또는 Netlify CLI의 빌드 포함 배포를 사용하세요. `dist`만 드래그해서 올리면 API 함수가 없습니다.
2. 기본 백엔드는 현재 기말 ngrok 주소입니다. 다른 서버로 옮기면 Netlify Functions 환경변수 `BIGYO_API_ORIGIN`을 백엔드의 HTTPS 원점(경로 없이)으로 지정하고 다시 배포하세요. 이 값은 주소이며 자격증명이 아닙니다. 프런트에는 토큰을 넣지 않습니다.
3. 배포 주소의 `/api/health`에서 카드 1,000개를 확인한 후 새 브라우저로 카드를 선택하고 새로고침해서 기록 유지까지 확인하세요. 원래 ngrok 주소와 Netlify 주소는 서로 다른 쿠키를 사용합니다.
4. Mac이 자거나 FastAPI·ngrok가 꺼지면 **온라인 투표와 공용 순위는 중단**됩니다. `/practice/`는 서버 없이 예시 카드만 체험하는 별도 페이지이고 실제 데이터에 쓰지 않습니다. 상시 평가를 보장하려면 SQLite 영구 디스크가 있는 상시 백엔드를 사용하세요. 임시 디스크에 운영 DB를 두면 재배포 시 데이터가 사라질 수 있습니다.

빌드와 게이트웨이 검사에는 별도 Node 패키지가 필요 없습니다.

```sh
node scripts/build-site.mjs
node --test scripts/gateway.test.mjs
```

## 외부 공유

FastAPI를 실행한 상태에서 다른 터미널을 열어 연결합니다.

```sh
brew install ngrok
.venv/bin/python tunnel.py
```

[ngrok 대시보드](https://dashboard.ngrok.com/get-started/your-authtoken)의 본인 인증 토큰을
숨김 입력란에 붙여 넣습니다. 토큰은 파일이나 명령줄 인수에 저장하지 않고 ngrok 프로세스에
환경 변수로 전달합니다. 접속 주소는 <http://127.0.0.1:4040>에서 확인합니다.

Mac과 FastAPI·ngrok 프로세스가 실행 중이어야 외부에서 접속할 수 있습니다.
상시 운영에는 별도 서버 호스팅이 필요합니다. [ngrok 공식 안내](https://ngrok.com/docs/start)

## DB와 사용자

기본 DB 경로는 `.data/bigyo.sqlite3`이며 `BIGYO_DB` 환경 변수로 바꿀 수 있습니다.
DB와 로그·인증 정보는 Git에 포함하지 않습니다. FastAPI는 명시된 화면과 API만 제공하며,
프로젝트 전체를 정적 파일 서버로 공개하지 않습니다.

| 테이블 | 내용 |
| --- | --- |
| questions | 1,000개 카드 |
| users | 익명 세션 해시, 카드 순서, 패스 기록, 보너스 만료 시각 |
| votes | A/B 선택, 적립액, 선택 시각 |
| ledger | 웰컴 포인트, 선택 적립, 출금 신청 차감 |
| withdrawals | 요청 번호별 출금 신청 내역 |
| referrals | 초대 관계와 친구의 첫 선택 완료 시각 |
| demo_users | 임의로 생성한 예시 참여자 구분 |

HttpOnly 쿠키로 사용자를 식별합니다. 같은 주소·브라우저의 쿠키가 남아 있으면 이어 할 수
있습니다. 쿠키를 지우거나 다른 기기를 사용하면 새 사용자로 시작합니다. localhost와 ngrok
주소도 서로 다른 사용자입니다. 로그인과 계정 복구는 아직 구현하지 않았습니다.

SQLite WAL 모드이므로 실행 중인 DB 백업에는 SQLite `.backup` 또는 Python의
`sqlite3.Connection.backup()`을 사용하세요. ‘내 기록 초기화’는 현재 사용자의 기록만
초기화하며, 초대 완료 내역은 보존해 같은 친구의 보너스가 재지급되지 않도록 합니다.

## 예시 데이터

빈 순위표와 100% 투표 결과를 피하고 화면을 살펴볼 수 있도록 예시 참여자 20명을 추가할 수 있습니다.
서버를 한 번 실행하여 DB를 만든 다음 실행하세요.

```sh
.venv/bin/python seed_demo.py
```

투표 11,038개가 생성되며, 각 카드에 6~16표와 A/B 양쪽 최소 2표가 들어갑니다.
누적 적립은 60~20,650P입니다. 결과에는 ‘예시 데이터 N표 포함’, 순위에는 ‘예시 참여자’를
표시하며 실제 사용자 통계와 구분합니다. 같은 명령을 반복해도 중복 생성되지 않습니다.
기존 사용자 기록은 바뀌지 않으며, 예시 참여자용 로그인 정보는 발급하지 않습니다.

## API

변경 요청에는 `X-Bigyo-Client: web` 헤더가 필요합니다. 브라우저는 동일 출처 쿠키를
사용합니다. CORS는 열지 않았으며 다른 출처의 변경 요청을 거부합니다.

| 경로 | 역할 |
| --- | --- |
| GET /api/health | 서버·DB 상태, 카드 수, 현금 지급 지원 여부 |
| POST /api/session?ref={userId} | 익명 세션 생성·복구, 새 사용자의 초대 관계 기록 |
| GET /api/state | 내 선택·잔액·신청 내역·카드 순서 |
| POST /api/votes | 선택 적립 및 초대받은 사용자의 첫 선택 확인 |
| GET /api/questions/{id}/result | 선택한 카드의 결과와 예시 투표 수 |
| POST /api/skip | 카드 패스 |
| GET /api/leaderboard | 상위 50명과 내 순위, 동점 공동 순위 |
| POST /api/withdrawals | 501과 추후 지원 예정 안내 반환, 차감·저장 없음 |
| POST /api/reset | 내 선택과 신청 기록 초기화 |

기존 `/api/demo/withdrawals`도 501을 반환하며 차감·저장하지 않습니다. `/api/demo/reset`은 호환 경로로 남아 있습니다.
직접 보너스를 지급하던 `/api/demo/boost`는 410을 반환하며 더 이상 적립하지 않습니다.
초대받은 친구의 첫 선택으로만 보너스가 시작되고, 진행 중인 보너스 시간은 중복 연장되지 않습니다.

## 검증

```sh
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m pytest -q
```

중복·동시 적립, 출금 요청 시 잔액·기록 보존, 초대 자격과 중복 지급 방지, 보너스 만료,
서버 재실행 후 DB 유지, 사용자 분리, 출처 검사, 비공개 파일 접근 차단,
예시 데이터 구분과 재실행 안전성을 검사합니다.

실제 지급을 도입하려면 사용자 인증·계정 복구, 광고 정산 재원, 출금 심사 및 지급 사업자
연동, 부정 적립 방지, 운영 서버·백업 정책을 추가해야 합니다.
