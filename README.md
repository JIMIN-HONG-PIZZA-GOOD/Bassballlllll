# PitchMotion AI

브라우저에서 투구 영상을 분석해 투수 관절점과 공의 궤적을 추적하고 구종(패스트볼 · 커브볼 · 슬라이더)을 판별하는 웹 앱입니다.

## 파일 구성
- `index.html`: 메인 페이지 구조
- `style.css`: UI 스타일시트
- `app.js`: 관절 추적, 공 검출·궤적 연결 및 구종 판별 로직

## GitHub Pages 배포 방법
1. `index.html`, `style.css`, `app.js`, `README.md`를 저장소 루트에 업로드합니다.
2. 저장소 **Settings → Pages**에서 Branch를 `main` / `(root)`로 설정하고 저장합니다.
3. 생성된 `https://<아이디>.github.io/<저장소명>/` 주소로 접속해 사용합니다.
