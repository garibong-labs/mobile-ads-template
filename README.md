# Mobile Ads Template

웹앱 하나를 iOS(**Capacitor + Google AdMob**)와 앱인토스(**Toss 인앱 광고**)에 함께 올리는 로컬 빌드용 예제입니다. 화면과 광고 흐름(`web/src/ads.ts`의 전면·리워드 컨트롤러)은 두 플랫폼이 공유하고, 플랫폼별 SDK 연결만 어댑터로 나눕니다. 점수를 올리는 기본 기능은 광고가 없어도 동작합니다. 네 광고 지면은 서로 다른 ID를 사용합니다.

| 경로 | 역할 |
|---|---|
| `web/` | 공유 웹앱. `src/main.ts`가 플랫폼을 고르고, `src/ads.ts`가 공용 광고 컨트롤러 |
| `web/src/admob.ts` | iOS 어댑터: `@capacitor-community/admob`(UMP 동의, 배너, 전면, 리워드) |
| `web/src/toss.ts`, `mock.ts` | Toss SDK 어댑터, 브라우저 Mock |
| `ios/`, `capacitor.config.ts` | Capacitor iOS 셸(`npx cap add ios`로 만든 Xcode 프로젝트) |
| `scripts/patch-admob.mjs` | AdMob 플러그인 8.2.1의 iOS 수명주기 버그 보정(`npm ci` 때 자동 적용, 게임 앱들과 동일) |

| 지면 | iOS (Capacitor · AdMob) | Toss (WebView) |
|---|---|---|
| 배너 1 | 하단 고정 적응형 배너 | 리스트형 배너 |
| 배너 2 | 하단 고정 300×250 배너(배너 1과 전환) | 피드형 배너 |
| 전면형 | Interstitial | 전면형 광고 그룹 |
| 리워드형 | Rewarded | 보상형 광고 그룹 |

## 로컬 빌드만 사용

**현재 iOS와 Toss 모두 개발자 컴퓨터에서만 빌드합니다.** CI, 클라우드 빌드, 자동 업로드는 없습니다. 운영 Google Ads 앱 ID·광고 단위 ID와 Toss 광고 그룹 ID의 설정 원본은 저장소 루트의 **`.env.ads.local` 한 곳뿐**이며, 이 파일은 Git에서 무시됩니다. `live` 명령은 이 파일만 읽습니다. 셸 환경, CI 변수, 소스에 같은 값을 넣지 마세요. 빌드된 앱에는 실행에 필요한 값이 들어가므로, 운영 산출물도 공유하거나 Git에 추가하지 마세요. 클라이언트에서 추출할 수 있는 ID이지 API 비밀키는 아닙니다.

```sh
npm ci                          # Node 24 이상 (Node 24 LTS 권장)
npm test && npm run typecheck   # 로컬 단위 테스트 및 타입 검사
npm run dev:toss                # 브라우저 Mock: 실제 광고 요청 없음
npm run build:ios -- demo       # Vite → cap sync → xcodebuild, iOS Simulator용 (macOS + Xcode)
npm run build:toss -- demo <Console-appName>
```

`<Console-appName>`은 토스 콘솔에서 **실제로 등록한 앱의 appName**으로 바꾸세요. 예제 저장소 이름이나 표시 이름을 그대로 추정해서 쓰지 마세요. 코드 검토용으로 로컬 패키징만 검증할 때는 임의 이름을 사용할 수 있지만, 그 패키지는 등록된 앱에서 테스트할 수 없습니다.

- iOS 데모: `.local-build/ios/demo-simulator/App.app`. Simulator에 설치해 실행합니다. 앱 ID와 네 단위 ID는 Google 공식 테스트 ID입니다. 기기 빌드는 끝에 `device`를 붙이며 결과는 서명되지 않습니다. 실기기 설치·아카이브에는 앱별 bundle identifier(`capacitor.config.ts`와 Xcode 프로젝트), 개발 팀 및 서명이 필요합니다.
- iOS 빌드는 `web/`을 `.local-build/ios/web`에 빌드하고 `cap sync ios`로 복사한 뒤, 추적되는 `ios/App/App/Info.plist`에 `GADApplicationIdentifier`를 더한 사본으로 빌드합니다. 추적 파일에는 App ID를 넣지 마세요. `npm run ios:open`으로 Xcode를 직접 열어 빌드하면 App ID가 없어 광고 SDK가 시작되지 않습니다. 운영 앱의 Xcode 아카이브 흐름은 앱 저장소에서 따로 구성하세요(예: Tile Trio의 빌드 단계 스크립트).
- Toss 데모: `.local-build/toss/demo/<appName>/verified/<appName>.ait`. 공식 테스트 ID 4개로 만든 패키지입니다. SDK 광고는 **샌드박스에서 동작하지 않습니다**. 콘솔 테스트용 앱스킴/QR로 지원되는 토스 앱에서 확인하세요. 테스트용 업로드와 운영 제출은 다른 작업이며 이 명령으로는 업로드하지 않습니다.
- 브라우저 Mock은 실제 Toss SDK 검증이 아닙니다. 화면, 배너 자리, 전면 닫기, 리워드 완료/중단 흐름을 확인하는 용도입니다.

### 출시용 광고를 사용하는 로컬 빌드

`cp .env.ads.example .env.ads.local` 후 해당 플랫폼의 항목을 채웁니다. 빈 줄, `#` 주석, 따옴표 없는 `KEY=value`만 사용합니다. 다른 플랫폼 값은 비워도 됩니다. App ID의 `~`와 Google 단위 ID의 `/`를 바꾸지 마세요. Toss 그룹은 콘솔에서 **지면별 광고 형식**을 확인 후 복사하세요.

```sh
npm run build:ios -- live device
npm run build:toss -- live <Console-appName>
```

- `live`는 누락·형식 오류·테스트 ID·중복 지면 ID를 거부합니다. ID 형식 검사는 계정 소유권이나 올바른 광고 형식을 증명하지 않습니다.
- 결과는 `.local-build/ios/live-device/` 또는 `.local-build/toss/live/<appName>/verified/`에 분리됩니다. Toss는 AIT를 다시 열어 앱 이름, 웹 파일 바이트, 지면 ID와 SHA-256을 확인합니다. 같은 대상 빌드 실패 시 기존 결과를 재사용하지 마세요. 빌드는 한 번에 한 명령만 실행하세요.
- **데모 산출물을 출시용으로 제출하거나 운영 ID로 테스트 광고를 요청하지 마세요.** 증분 빌드나 아티팩트 이름만 믿지 말고 모드·경로·해시를 확인하세요. 이 예제는 업로드, 출시, 앱 서명을 하지 않습니다.

## 구현과 검증 체크리스트

### iOS · AdMob

- [Google Mobile Ads 시작하기](https://developers.google.com/admob/ios/quick-start), [테스트 광고](https://developers.google.com/admob/ios/test-ads), [UMP 개인정보 처리](https://developers.google.com/admob/ios/privacy), [@capacitor-community/admob](https://github.com/capacitor-community/admob). 네 지면 ID는 웹 번들에, App ID는 빌드용 Info.plist 사본에 들어갑니다. 운영 앱에 적용할 때는 Google 문서의 최신 SKAdNetwork 항목과 앱의 개인정보 공개·지역별 동의를 별도로 점검하세요.
- **ATT**: 이 예제는 맞춤 광고(추적)를 허용하는 구성이라 App Review 5.1.2(i)에 따라 ATT를 묻습니다. UMP 동의와 ATT는 별개입니다(Tile Trio는 GDPR 창만 띄우고 ATT가 없어 거절된 사례). 예제는 UMP 동의(AdMob IDFA 안내 메시지가 ATT를 띄움) → 동의 메시지가 없는 사용자만 직접 ATT 요청 → SDK 시작 순서로 동작하고 Info.plist에 `NSUserTrackingUsageDescription`(en/ko)을 넣습니다. AdMob IDFA 안내 메시지, ASC 앱 개인정보·연령 등급·심사 메모까지 **[iOS ATT 적용 가이드](docs/ios-att.md)** 를 따르세요.
- 실행마다 UMP 상태를 갱신합니다. 처음 갱신에 실패하면 연결 복구 후 **광고 다시 준비**로 재시도할 수 있습니다. 필요한 동의 폼을 보여준 뒤 `canRequestAds`가 허용될 때만 SDK를 시작하고 광고를 요청합니다. 개인정보 설정이 요구되면 진입점을 표시하고, 설정을 바꾸면 광고를 멈춘 뒤 다시 판단합니다. 기본 기능은 동의 흐름과 무관하게 동작합니다.
- 전면·리워드는 Toss와 같은 공용 컨트롤러(`fullscreen()`)로 미리 준비하고 한 번만 표시합니다. 플러그인의 보상 이벤트에서만 표시 시도당 한 번 보상을 지급합니다.
- 플러그인은 **네이티브 배너를 WebView 위에 한 번에 하나만** 그립니다. 예제는 하단에 고정하고 높이만큼 페이지 하단 여백(`--ad-bottom`)을 두며, 버튼으로 배너 1·2를 전환해 두 지면을 확인합니다. 실패하면 여백을 0으로 되돌립니다. 예제 보상은 메모리에만 저장합니다. 실제 앱은 부정 수급 방지와 재실행 복구가 필요한 보상을 별도로 설계하세요.

### Toss · 인앱 광고

- [전면형·보상형 사용 가이드](https://developers-apps-in-toss.toss.im/documentation/common/monetization/iaa/interstitial-rewarded-ad#usage-guide), [WebView 배너 사용 패턴](https://developers-apps-in-toss.toss.im/documentation/common/monetization/iaa/web-banner#usage-patterns), [토스 앱 테스트](https://developers-apps-in-toss.toss.im/guide/operation/toss.md). 문서 확인일: 2026-12-09.
- API 호출 전 `isSupported()`를 확인하고 전면 두 지면을 순차로 미리 로드합니다. Android 토스 5.266.x~5.267.x에서는 앱이 직접 시작하는 배너 초기화·부착 및 전면형 로드도 공용 큐로 순서대로 처리합니다. SDK 내부 배너 자동 갱신은 앱이 제어하지 않습니다. `loaded`가 온 같은 ID만 표시하고, 닫히거나 표시 실패 후 새 광고를 로드합니다. `userEarnedReward`에서만 한 번 지급합니다. 노출·클릭·닫기만으로는 지급하지 않습니다.
- `1003` 재고 부족은 기본 기능을 유지하며 15초 뒤 한 번만 자동 재시도합니다. 대기 중에는 자동 재시도 상태를 표시합니다. `1005` 제한은 해당 버튼을 숨기고 다시 요청하지 않습니다. 기타 오류와 구버전 `NO_AD`는 안내 후 수동 재시도만 제공합니다. 로드·표시 시작 콜백 누락에는 타임아웃을 사용합니다. 앱이 백그라운드에 있으면 표시 시작 타임아웃을 멈추며, SDK가 표시를 확인한 시도는 닫기·오류·화면 제거까지 보상 콜백을 유지합니다. 확인된 광고가 닫힘 이벤트를 안 보내면 추가 광고를 띄우지 않지만 예제의 기본 기능과 뒤로 가기는 막지 않습니다. 콜백 해제는 **네이티브 광고를 강제로 닫지 않습니다**.
- 배너는 토스 앱 5.241.0 이상과 SDK 지원 여부를 확인합니다. 초기화 성공 후 빈 DOM에 지면별로 부착합니다. 화면 폭 100%, 인라인 자동 높이를 유지하고 빈 광고·초기화 실패·렌더링 실패는 그 자리만 접습니다. 화면이 제거되면 소유한 슬롯을 `destroy()`하고 전면 콜백 등록을 해제합니다. 광고가 없어도 기본 기능·스크롤·뒤로 가기는 막지 않습니다.

### 기기 확인 항목

1. 두 배너가 콘텐츠를 가리지 않고 스크롤됩니다. 미지원·재고 부족에서는 빈 광고 공간이 남지 않습니다.
2. 전면 광고를 닫고 바로 점수를 올릴 수 있습니다. 리워드 조기 닫기는 +0, 시청 완료는 정확히 +1입니다.
3. 네트워크 오류, 광고 제한·표시 실패, 앱 복귀·뒤로 가기에도 기본 기능을 쓸 수 있습니다. iOS 개인정보 설정을 열고 닫은 뒤에도 다른 버튼이 눌려야 합니다.
4. iOS ATT: 새로 설치한 뒤 UMP가 ATT를 띄우거나, 동의 확인이 성공해 앱의 직접 요청 대상이 되면 ATT 알림이 나타날 수 있습니다. 설정에서 추적이 꺼져 있거나, 동의 창에서 관련 항목을 모두 거부했거나, 동의 확인이 실패했거나(오프라인 등), 다른 권한 알림이 떠 있으면 알림 없이 진행됩니다. 광고 요청은 UMP가 허용할 때만 하며 ATT 허용·거부는 그 허용 여부를 바꾸지 않습니다. 실제 노출은 재고에 따라 달라집니다([경우별 표](docs/ios-att.md#사용자에게-보이는-흐름)).
5. 실제 앱에서는 전면 광고를 자연스러운 화면 전환에만 두고 노출 빈도를 제한하세요. 템플릿의 수동 시연 버튼을 자동 표시 정책으로 그대로 옮기지 마세요.
