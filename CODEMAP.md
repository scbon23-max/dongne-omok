# 코드맵 — 동네운동회 게임방

> 수정/새 세션 시작 전 **여기부터** 본다. 전체 파일을 안 읽고도 어디를 grep할지 알 수 있게 하는 지도.
> 위치는 줄번호가 아니라 **`// ---------- 섹션명 ----------` 주석을 grep**해서 찾는다(줄번호는 바뀜).

## 파일별 역할
| 파일 | 역할 |
|------|------|
| `index.html` | 로그인, 대기실, 각 게임방, 공통 대화상자 |
| `rank-hub.js`, `rank-hub.css` | 전체 랭킹 `#dng-rank`의 탭·한눈에·내 기록·날짜·공유 UI. `game.js`의 `openRank`가 조회와 공유를 연결한다. |
| `animal-pang/core.js` | 동물팡 판 계산 및 날짜별 동물 선택. [캐릭터 파일과 제작 기록](assets/character-prompts.md) |
| `styles.css` | 전체 스타일 |
| `config.js` | Supabase URL·공개키·채널(`ROOM: "main"`) |
| `sb.js` | Supabase 클라이언트 생성(`window.SB`) |
| `net.js` | 실시간 통신. 로비채널(상시)+방채널(입장시). presence·broadcast. **`rosterOf`=presence 배열의 마지막 항목 읽음**(track이 덮어쓰기 안 되고 쌓여서). **자동 재접속**: 채널 끊기면(CHANNEL_ERROR/TIMED_OUT/CLOSED) 지수 백오프로 재구독(세대 gen 가드로 중복 방지, 재접속 시 track+onReady 재실행=놓친 채팅 복구). 의도적 `leaveRoom`은 재접속 안 함 |
| `db.js` | Supabase 테이블 CRUD(accounts/allowlist/games/chat) + 로그인/해시(`login`,`loginHash`,`hashPw`) |
| `admin-members.js` | 회원 관리 통합 목록·검색·가입 상태 필터·삭제 확인. `game.js`의 `openAdmin`에서 연다. `Db.listMembers`가 두 목록을 합치며 `Db.deleteMember`는 가입 허용부터 해제한 뒤 계정을 삭제한다. 두 요청은 별개이므로 일부 실패 시 완료로 표시하지 않고 같은 버튼으로 재시도한다. |
| `renju.js` | **오목 규칙 엔진**(금수 33/44/장목, 승리판정). 순수 로직 |
| `alkkagi.js` | **알까기 물리 엔진**(튕김·충돌·판밖퇴출, 점령전 과녁점수). 직사각형 좌표 `SW`(폭)·`SH`(높이), 과녁중심 `TCX/TCY`. `MAX_PULL`=최대파워 당김거리, `MAXV`=최대속도, `setKomi` |
| `omok-ai.js` | **오목 AI 엔진**(클라이언트, 서버비용 0). `OmokAI.bestMove(board, color, level)` — 패턴평가(열린3·4·5목) 오펜스+디펜스. level: easy/medium/hard. 게임 연결은 game.js `startAiGame`/`aiTick`(혼자착석 시 "AI와 두기" 버튼) |
| `game.js` | **컨트롤러(오케스트레이터)** — 나머지 전부. 아래 섹션 참조 |

## game.js 섹션 (grep: `// ----------`)
로그인/입장 · 로비 · 방입장/나가기 · 알까기대전 · 방장선출 · 메시지 · 착수 · 무르기 · 기권 · 무효 · 타이머 · 이름/자리/차례 · 참가자목록 · 관리자 · 랭킹/시즌 · 보드(오목 그리기) · 채팅 · 토스트 · 사운드 · 규칙 · 이벤트바인딩(`function bind`)

## 핵심 상태·객체 (game.js 상단)
- `G` = 오목 상태(seats/turn/started/over/board/rev/history…), `A` = 알까기 상태(seats/turn/mode/score…)
- `me` = {nick, isAdmin} · `roster` = 지금 이 방 사람 · `lobbyRoster` = 로비채널 전체(방에 있는 사람 포함)
- `curGame` ∈ {omok, alk}(화면) · `curRoomGame` ∈ {omok, alk, alk_terr}(방 종류)
- `netMode`(방 접속중) · `lobbyMode`(로비 접속중) · `amHost`(내가 방장) · `hostNick`

## 2026-09-08 점검 후 추가된 경로

- 사용자 지정 제외 범위는 `AGENTS.md`의 `User Preferences — Game Room`을 따른다.
- 개인 제시어: `Net.sendPrivate` → 참가자의 `room-private:<room>:<clientSessionId>` 수신 경로. 자신의 수신 경로만 구독하고 전송자는 상대 경로를 구독하지 않는다. 캐치마인드는 `cm_secret_ack` 수신 확인·1초 간격 재전송을 사용한다. 공유 상태에 진행 중인 정답을 넣지 않는다.
- 경기 기록: `game.js`의 `queueRecordedGame` → `Db.queueGameResult`. 경기별 `resultId`를 스냅샷에 포함하고 브라우저 임시 보관·자동 재시도를 적용한다. `recorded`는 성공 응답 뒤에만 켠다. `showLobby`에서 `Db.retryGameResults`로 미완료 저장을 복구한다.
- 경기 기록 배포 전 `supabase/migrations/202609080001_game_result_idempotency.sql` 적용 필요. `games.result_id` 고유 인덱스로 재시도 중복을 막는다. 원격 반영 권한은 `AGENTS.md`를 따른다.
- 홀덤 순위: 서버의 `allRankingRows`가 마지막 키 다음부터 끝까지 읽어 지갑·테이블·관리자 조회 제한 누락을 막는다. 핸드 수와 개인 상세 손익은 기존 `holdem_completed_hand_counts`·`holdem_player_asset_stats` 데이터베이스 집계를 유지한다.
- 회귀 검사: `renju-input-and-fours.test.js`, `game-result-persistence.test.js`, `holdem-ranking-pagination.test.js`, 기존 `net-transport.test.js`와 `catchmind-regression.test.js`.
- 홀덤 추가 점검: `202609080002_holdem_audit_fixes.sql`은 정산 입력을 8명으로 맞추고 `holdem_today_net_by_nickname`, `holdem_profile_asset` 집계를 추가한다. Edge Function의 `boundedSnapshot`은 전송 기록만 줄이고 저장 기록을 유지한다. `reservedTopUpBalances` → 엔진 `settleReservedTopUps`는 부족한 충전 예약만 취소하며 CAS 충돌 시 잔액을 다시 확인한다.
- 홀덤 회귀 검사: `tests/holdem-audit-fixes.test.js`는 7·8인 정산, 대형 기록 응답, 제한 시간, 예약 충전·요청 경합, 한글 재접속, 집계 오류, 참가 실패를 검사한다. `tests/holdem-sql-audit.cjs <PGlite 패키지 경로>`는 실제 PostgreSQL 함수로 8인 정산과 1,001개 기록·501개 방 집계를 검증한다. 서버 배포에는 `index.ts`와 `holdem-engine.js`를 함께 포함한다.

## 자주 건드리는 함수 (grep 대상)
- 접속수/목록: `updateOnlineCounts`, `renderGameOnline`, `renderLobbyOnline`, `lobbyPeople`(로비=viewing 없는 사람), `clubOnlineCount`
- 방 목록/이동: `renderRoomList`, `renderRoomStrip`, `switchRoom`, `enterRoom`, `leaveRoomToLobby`
- 채팅: `sendChat`/`sendLobbyChat`, `addChatTo`, `pushOverlay`(판 위 오버레이, game별)
- 자리/차례: `renderPresenceUI`, `renderPlayersList`(참가자모달=방장 자리배정), 좌석 chip 탭
- 랭킹: `openRank`(game 또는 "all"), `renderSeason`, `rankTab`, `computeSeasonRank`
- 사운드: `initAudio`(첫 상호작용에 자동해제 `unlockAudio`), `playStone` 등
- 규칙: `buildRules`/`buildAlkRules`/`buildTerrRules` → `showRules(game)`; 메뉴 2뎁스(`menu-rules-btn`)

## 규칙 / 관례 (중요)
- **새 게임 추가 = 그 게임 엔진을 별도 .js로** (renju/alkkagi처럼). `game.js`엔 UI 배선만 얇게 붙인다. game.js를 더 부풀리지 말 것.
- **배포 = `git push`** (드래그 아님). `git add -A && commit && push` → GitHub Pages가 1~2분 내 자동반영. repo=`scbon23-max/dongne-omok`(공개). 슈팅게임 repo와 완전 별개.
- **Supabase 스키마 변경(ALTER/CREATE)은 사용자가** 대시보드 SQL Editor에서(나는 줄 CRUD만). **오목 복기용**: `games` 테이블에 `moves jsonb` 열 필요(`ALTER TABLE games ADD COLUMN moves jsonb;`). 없어도 recordGame이 moves 빼고 재기록해 안 깨짐(복기만 비활성).
- **presence 함정**: track이 덮어쓰기 안 되고 쌓임 → `net.js` `rosterOf`가 `m[m.length-1]`(최신) 읽음. 로비 사람 판별은 meta의 `viewing`(방에 있으면 roomId, 로비면 null).
- **접속 표기**: 방 우측 접속헤더 = `N명 · 전체 N명`(방인원·전체 온라인) / 로비 접속헤더 = `N명 · 전체 N명`(로비인원·전체). 로비 헤더에 "온라인 N명"(전체)도 별도 표시.
- **검증**: 화면/실시간은 로컬 서버+2탭 또는 격리채널(`OMOK_CONFIG.ROOM` 임시덮기) 후 원복. 실클럽(`main`) 오염 주의. 로그인 테스트 후 `localStorage.omok_auth` 정리(자동로그인 방지).
- 상세 이력/함정은 `HANDOFF.md`.
