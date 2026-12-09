# iOS ATT(App Tracking Transparency) 적용 가이드

Google 광고(AdMob + UMP)를 넣는 iOS 앱은 **ATT 권한 요청을 반드시 함께 넣습니다.** 이 문서는 코드, AdMob 콘솔, App Store Connect(ASC)에서 할 일을 한곳에 모은 체크리스트입니다. 문서 확인일: 2026-12-09.

## 왜 필요한가

- UMP의 GDPR 동의 창은 "Personalised advertising" 같은 맞춤 광고 목적을 보여 줍니다. 애플은 화면만 보고 판단하므로, 이 창을 띄우면서 ATT를 묻지 않으면 **5.1.2(i)** 로 거절합니다. GDPR 동의와 ATT는 별개입니다.
- 비개인화 광고(`npa`)만 요청해도 소용없습니다. Google EU 정책상 GDPR 창 자체(기기 저장 동의)는 필요하고, 그 창이 맞춤 광고를 언급하기 때문입니다.
- 실제 사례: Tile Trio 1.0.3이 GDPR 창만 띄우고 ATT가 없어 거절됐고, ATT를 넣은 1.0.6으로 통과했습니다.

## 사용자에게 보이는 흐름

| 지역 | 순서 |
|---|---|
| 유럽(EEA·영국·스위스) | GDPR 동의 창 → IDFA 안내 → ATT 알림 |
| 그 외 | IDFA 안내 → ATT 알림 |

- AdMob에 IDFA 안내 메시지를 게시하면 UMP가 동의 폼(`showConsentForm()`) 안에서 안내 화면과 ATT 알림을 직접 띄웁니다.
- 메시지가 없거나 폼을 못 불러온 경우(오프라인 등) 템플릿이 UMP 직후 플러그인의 `requestTrackingAuthorization()`으로 ATT 알림만 띄웁니다. 어느 경우든 **광고 SDK 시작 전에** ATT를 한 번 묻습니다.
- 허용·거부 모두 광고는 정상 요청합니다. 거부하면 SDK가 IDFA 없이 요청합니다. 거부했다고 기능을 막거나 다시 묻지 마세요(시스템 알림은 앱 설치당 한 번만 뜹니다).

## 1. 코드 (템플릿에 적용된 내용)

| 항목 | 위치 |
|---|---|
| ATT 요청(`trackingAuthorizationStatus`가 `notDetermined`일 때만) | `web/src/admob.ts`의 `admobTracking()` |
| 호출 순서: UMP 동의 → ATT → `AdMob.initialize()` | `web/src/main.ts`의 `mountIos()` |
| `NSUserTrackingUsageDescription` 기본(영어) 문구 | `ios/App/App/Info.plist` |
| 언어별 문구(Xcode 프로젝트에 리소스로 등록) | `ios/App/App/{en,ko}.lproj/InfoPlist.strings` |
| 빌드 산출물 검사(문구 누락 시 실패) | `scripts/build-ios.mjs` |
| 테스트 | `tests/ios-att.test.mjs` |

`AppTrackingTransparency` 프레임워크는 `@capacitor-community/admob` 플러그인이 `import`하므로 따로 링크하지 않아도 됩니다.

새 앱에 옮길 때:

1. 문구의 "This app"/"이 앱"을 앱 이름으로 바꿉니다. 영어 문구는 `Info.plist`와 `en.lproj` 두 곳이 같아야 테스트가 통과합니다. 통과 사례 문구:
   - ko: 타일 트리오는 광고로 무료 운영됩니다. 허용하면 관심사에 더 맞는 광고가 표시됩니다.
   - en: Tile Trio stays free with ads. If you allow tracking, you'll see ads that are more relevant to you.
2. 광고 요청에 `npa`(비개인화)를 강제하지 마세요. ATT 결과와 UMP 동의가 개인화 여부를 정합니다.
3. ATT 요청은 앱이 활성 상태일 때만 알림이 뜹니다. 템플릿처럼 첫 화면이 뜬 뒤 UMP 흐름에 이어서 부르세요. 활성 상태가 아니어서 알림이 뜨지 않았다면 다음 실행 때 다시 묻습니다.
4. 앱인토스(Toss) 미니앱은 토스 앱 안에서 실행되므로 ATT 대상이 아닙니다. 이 문서는 iOS 앱에만 적용합니다.

## 2. AdMob 콘솔

1. **개인 정보 보호 및 메시지 > IDFA 설명**에서 앱용 메시지를 만들고 게시합니다. 영어를 기본으로, 한국어를 추가합니다. 문구는 Google 기본 문구로 충분합니다.
2. 유럽 사용자가 있으면 **GDPR 메시지**도 게시되어 있어야 합니다(없으면 EEA에서 광고가 나가지 않습니다).
3. 게시 후 앱에 반영되기까지 최대 1시간 걸립니다.

## 3. App Store Connect

**앱 개인정보(App Privacy)** — "데이터 수집 안 함"이면 아래처럼 바꿉니다. IDFA를 요청하려면 기기 ID를 추적 목적으로 신고해야 합니다.

| 데이터 유형 | 용도 | 사용자 신원 연결 | 추적 사용 |
|---|---|---|---|
| 기기 ID | 타사 광고, 분석 | 예 | **예** |
| 광고 데이터 | 타사 광고, 분석 | 예 | **예** |
| 제품 상호작용 | 타사 광고, 분석 | 아니요 | 아니요 |
| 대략적 위치 | 타사 광고 | 아니요 | 아니요 |
| 성능 데이터 | 타사 광고, 분석 | 예 | 아니요 |
| 충돌 데이터 | 분석 | 아니요 | 아니요 |

**연령 등급** — 설문의 "광고"를 "예"로 바꿉니다(아니요로 두면 2.3.6 거절).

**심사 메모** — 예전 "no ads / no analytics" 문장이 남아 있지 않은지 확인하고, ATT 흐름을 적습니다. 예시:

> This version adds Google AdMob ads. On first launch the app shows Google's consent message where required (EEA/UK/Switzerland), then an explanation screen and the App Tracking Transparency prompt. Ads are shown whether or not tracking is allowed; if the user declines, ads are requested without the IDFA. To see the prompt again, delete and reinstall the app.

**개인정보 처리방침** — 광고 SDK(Google AdMob)와 광고 식별자 사용을 적습니다. 문의 메일은 contact@garibong.dev.

## 4. 확인 방법

1. 앱을 삭제하고 새로 설치해 실행합니다(ATT는 설치당 한 번만 뜹니다).
2. 안내 화면 → ATT 알림이 뜨는지, 알림의 문구가 기기 언어(ko/en)에 맞는지 봅니다.
3. **허용**과 **거부** 각각에서 배너·전면·리워드 광고가 정상인지 봅니다.
4. 설정 > 개인정보 보호 및 보안 > 추적에 앱이 나오는지 봅니다.
5. EEA 흐름은 UMP 디버그 설정(`debugGeography`)이나 VPN으로 확인합니다. 테스트 코드를 운영 빌드에 남기지 마세요.

참고: [Google: IDFA 메시지 표시](https://developers.google.com/admob/ios/privacy/idfa), [AdMob 도움말: IDFA 설명 메시지](https://support.google.com/admob/answer/10115027), [Apple: requestTrackingAuthorization](https://developer.apple.com/documentation/apptrackingtransparency/attrackingmanager/requesttrackingauthorization(completionhandler:)).
