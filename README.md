# 잠실 드론 시뮬레이터

롯데월드타워·석촌호수·한강·잠실종합운동장 일대를 나는 웹 드론 시뮬레이터 (Three.js, 단일 HTML).

## 실행
- `release/jamsil-drone.html`을 크롬(PC·태블릿)에서 엽니다.
- **실사 지도**: 시작 화면에 Google Maps Platform API 키(Map Tiles API 사용 설정)를 붙여넣고 저장 → Google 실사 3D 타일로 실제 잠실을 비행합니다. 키는 그 브라우저의 localStorage에만 저장됩니다.
  - Google 실사 타일은 **한국 건물 입체를 제공하지 않아** 위성사진 입힌 지형만 나옵니다. 그래서 OpenStreetMap(Overpass API)의 실제 건물 윤곽·높이·층수로 입체 건물을 세우고, 롯데월드타워는 데이터에 없으면 직접 만든 모델로 세웁니다. 건물 데이터는 처음 한 번 받아 브라우저 캐시에 저장합니다.
  - 브이월드 3D 건물(표준 3D Tiles, 사진 외벽, 키 불필요)을 먼저 시도합니다. 받아지면 OSM 건물을 숨기고, 높이 기준 차이(지오이드 등)는 Google 지형에 맞춰 자동 보정합니다. 브이월드는 해외 접속을 막으므로 한국에서만 동작할 수 있고, 주소는 비공개 경로라 바뀔 수 있습니다(`src/real.js`의 `VWORLD_TILESETS`). 브이월드 이용약관상 3D 데이터 이용 조건이 명확하지 않으니 개인 비상업 용도로만 쓰세요.
- **근사 지도**: 키 없이 바로 비행 (손으로 배치한 랜드마크 + 절차 생성 도시).

## 조작
W/S 상승·하강, A/D 회전, 방향키 전진·이동, Shift 스포츠, C 카메라, F 보조↔수동, N 낮/밤(근사 지도), M 지도, R 리셋, Esc 메뉴. 게임패드(모드 2)·터치 스틱 지원.

## 개발
```
npm install
npm run build            # dist/index.html 생성
node scripts/e2e.mjs     # 근사 지도 시나리오 10개 (Playwright)
node scripts/e2e-real.mjs  # 실사 모드 시나리오 26개 (Google 서버를 가짜 타일로 가로채 검증)
```
- `src/world.js` 근사 지도, `src/real.js` 실사 지도(3d-tiles-renderer + GoogleCloudAuthPlugin), `src/osm.js` OpenStreetMap 건물, `src/drone.js` 비행 물리, `src/main.js` 렌더·입력·HUD·미션.
- 좌표: 원점 = 롯데월드타워(37.51253, 127.1025), +X 동, -Z 북, +Y 위. 실사 모드는 이착륙장 지면을 0m로 보정.

## 가정·한계
- 보조 모드는 GPS 위치 유지(바람 상쇄, 스틱을 놓으면 정지). 수동 모드에서만 바람에 밀립니다.
- 실사 모드에서는 물(한강·석촌호수)을 구분하지 못해 수면은 지면처럼 착지됩니다. 밤 모드도 실사에서는 지원하지 않습니다(촬영된 낮 풍경).
- 실사 체크포인트는 실제 위경도 기준이며, 건물에 묻히지 않게 지표·옥상 + 25m 이상으로 자동 상향됩니다.

## 하지 말 것
- `import.meta.url`을 쓰는 three.js 애드온은 IIFE 번들에서 깨진다 → build.mjs의 `define`으로 CDN 경로 고정.
- 지면 접촉 판정은 하강 중(vy ≤ 0)일 때만 스냅할 것 (이륙 방해 회귀 이력).
- claude.ai 아티팩트에서는 외부 타일 서버가 막혀 실사 모드가 동작하지 않음 → HTML 파일로 열어야 함.
