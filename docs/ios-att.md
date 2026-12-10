# iOS ATT(App Tracking Transparency) 적용 가이드

이 템플릿은 맞춤 광고를 허용하는 구성(광고 요청에 `npa`를 강제하지 않고, 허용 시 IDFA 사용)이라 **ATT 권한 요청을 함께 넣습니다.** 이 문서는 코드, AdMob 콘솔, App Store Connect(ASC)에서 할 일을 한곳에 모은 체크리스트입니다. 문서 확인일: 2026-12-09.

## 왜 필요한가

- [App Review 5.1.2(i)](https://developer.apple.com/app-store/review/guidelines/#data-use-and-sharing): 앱이나 앱에 들어간 SDK가 애플 정의의 **추적**을 하면 ATT로 허락을 받아야 합니다. 지역별 동의(UMP의 GDPR 창)와 ATT는 별개이며, 하나가 다른 하나를 대신하지 않습니다.
- 이 템플릿의 기본 구성은 맞춤 광고(추적)를 허용하므로 ATT가 필요합니다. 이 구성을 바꾸지 않는 앱은 이 문서를 그대로 따르세요.
- 추적하지 않는 앱은 ATT 없이 낼 수도 있습니다. 단 `npa`와 IDFA 미사용만으로 추적이 없다고 볼 수는 없으니, 들어간 모든 SDK의 데이터 사용(다른 식별자·데이터 결합 포함)을 확인해 애플 정의의 추적이 없다는 근거를 갖춰야 합니다. 그때도 App Privacy와 심사 메모를 실제 동작에 맞게 적어야 합니다. 다만 아래 사례처럼 UMP 창이 맞춤 광고 목적을 보여 주면 심사에서 추적 앱으로 볼 수 있으니, 그 구성을 고르기 전에 메시지 설정과 심사 설명을 함께 점검하세요.
- 사례(Tile Trio 1.0.3, 2026-11): `npa: true`로 요청하면서 GDPR 창(맞춤 광고 목적 포함)만 띄우고 ATT가 없어 5.1.2(i)로 거절됐습니다. `npa`를 빼고 ATT를 넣은 1.0.6으로 통과했고, 이 템플릿은 그 구성을 따릅니다.

## 사용자에게 보이는 흐름

| 경우 (ATT 미결정일 때) | 순서 (직접 요청은 마지막 줄만, 나머지는 UMP가 관리) |
|---|---|
| EEA·영국·스위스, 아직 GDPR 동의 결정 안 함 | GDPR 동의 창 → (UMP가 판단해) ATT 알림 |
| EEA·영국·스위스, 이전에 GDPR 동의함 | IDFA 안내 → ATT 알림 |
| 그 외, IDFA 안내 메시지 게시됨 | IDFA 안내 → ATT 알림 |
| 그 외, 동의 메시지 없음(`NOT_REQUIRED`) | 앱이 직접 ATT 알림 |

EEA 순서는 Google의 [사용자에게 표시되는 메시지](https://support.google.com/admob/answer/10114020?hl=en#which_message) 기준입니다. 어느 줄이든 알림은 iOS 조건(추적 허용 설정, 앱 활성 상태)이 맞을 때만 뜹니다.

- AdMob에 IDFA 안내 메시지를 게시하면 UMP가 동의 폼(`showConsentForm()`) 안에서 안내 화면과 ATT 알림을 직접 띄웁니다.
- UMP 동의 메시지(GDPR 창이나 IDFA 안내)가 뜬 사용자에게는 **ATT를 UMP에만 맡깁니다.** 애플은 앞선 별도의 동의 화면에서 사용자가 관련 항목을 모두 거부했다면 ATT를 띄우지 말라고 안내하는데([Apple](https://developer.apple.com/app-store/user-privacy-and-data-use/#referencing-consent-requests)), 앱은 그 선택을 읽을 수 없기 때문입니다. 그래서 EEA 사용자의 ATT는 AdMob의 IDFA 안내 메시지에 달려 있습니다. **IDFA 안내 메시지 게시는 필수입니다.**
- 동의 메시지가 해당되지 않는 사용자(UMP 상태 `NOT_REQUIRED`, 광고 허용)에게만, IDFA 메시지가 아직 게시되지 않았거나 반영 전이라 ATT가 미결정이면 템플릿이 플러그인의 `requestTrackingAuthorization()`으로 직접 묻습니다. UMP 실패(동의 폼 표시 실패 포함)·상태 불명·광고 불가일 때는 직접 묻지 않습니다. 어느 경우든 ATT는 **광고 SDK 시작 전에** 처리됩니다.
- 광고 요청 여부는 언제나 UMP(`canRequestAds`)가 정합니다. ATT는 그와 별개로, UMP가 광고를 허용하면 ATT 허용·거부와 상관없이 광고를 요청하고, 거부하면 SDK가 IDFA 없이 요청합니다. 거부했다고 기능을 막거나 다시 묻지 마세요. 템플릿은 상태가 `notDetermined`일 때만 직접 요청하므로, 한 번 답한 사용자에게 템플릿이 다시 묻지는 않습니다. 직접 요청은 실행마다 최대 한 번(알림 없이 끝나면 포그라운드 재시도 한 번)입니다. iOS나 UMP가 자체 정책으로 다시 묻는 경우는 이 템플릿이 제어하지 않습니다.
- 알림이 뜨지 않을 수도 있습니다. 기기 설정에서 추적이 꺼져 있거나 제한된 경우(상태가 바로 `denied`/`restricted`), 동의 메시지에서 사용자가 관련 항목을 모두 거부해 UMP가 ATT를 띄우지 않은 경우, UMP 확인이 실패해(오프라인 등) 동의 흐름이 진행되지 않은 경우, 요청 순간 앱이 활성 상태가 아니었거나 다른 시스템 권한 알림이 떠 있던 경우입니다. 직접 요청이 알림 없이 끝나면 템플릿은 광고를 IDFA 없이 계속 진행하고, 다음에 앱이 앞으로 올 때 한 번만 다시 묻습니다(그 사이 동의가 바뀌면 취소).

## 1. 코드 (템플릿에 적용된 내용)

| 항목 | 위치 |
|---|---|
| 직접 ATT 요청 가능 여부(`NOT_REQUIRED` + 광고 허용) | `web/src/admob.ts`의 `Consent.directTracking` |
| 직접 ATT 요청(`notDetermined`일 때만, 최신 호출만 유효) | `web/src/admob.ts`의 `admobTracking()` |
| 호출 순서: UMP 동의(필요 시 IDFA 안내 → ATT) → 직접 ATT(해당 시) → `AdMob.initialize()` | `web/src/main.ts`의 `mountIos()` |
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
3. ATT 요청은 앱이 활성 상태일 때만 알림이 뜹니다. 템플릿은 화면이 보일 때까지 기다렸다가 묻고, 화면을 떠난 뒤(페이지 정리)에는 묻지 않으며, 알림 없이 끝나면 다음 포그라운드 전환에 한 번만 다시 묻습니다(`admobTracking()`).
4. 앱인토스(Toss) 미니앱은 토스 앱 안에서 실행되므로 ATT 대상이 아닙니다. 이 문서는 iOS 앱에만 적용합니다.

## 2. AdMob 콘솔

1. **개인 정보 보호 및 메시지 > IDFA 설명**에서 앱용 메시지를 만들고 게시합니다(필수: EEA 사용자의 ATT는 이 메시지로만 뜹니다). 영어를 기본으로, 한국어를 추가합니다. 문구는 Google 기본 문구로 충분합니다.
2. 유럽 사용자가 있으면 **GDPR 메시지**도 게시되어 있어야 합니다(없으면 EEA에서 광고가 나가지 않습니다).
3. 게시 후 앱에 반영되기까지 최대 1시간 걸립니다.

## 3. App Store Connect

**앱 개인정보(App Privacy)** — 앱과 제3자 SDK가 **실제로** 수집·사용하는 데이터를 신고합니다([Apple 안내](https://developer.apple.com/app-store/app-privacy-details/)). 정답표가 아니라 점검 순서입니다.

1. 쓰는 Google Mobile Ads SDK 버전의 [데이터 공개 안내](https://developers.google.com/admob/ios/privacy/data-disclosure)와 SDK 개인정보 매니페스트를 확인합니다.
2. 미디에이션 어댑터, 분석·크래시 SDK 등 앱이 추가로 넣은 SDK의 공개 내용을 더합니다.
3. 데이터별로 용도, 사용자 신원 연결 여부, 추적 사용 여부를 정합니다. IDFA를 요청하는 앱은 기기 ID를 추적 목적으로 신고해야 합니다.

예시 — Tile Trio 1.0.6(GMA SDK + UMP만, 미디에이션·별도 분석 SDK 없음, 맞춤 광고 허용)에서 신고해 승인된 값입니다. 구성이 다르면 그대로 복사하지 마세요.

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

> This version adds Google AdMob ads. On first launch, Google's consent message is shown where required (EEA/UK/Switzerland). While tracking is undecided, the App Tracking Transparency prompt may appear: Google's message flow presents it, or, where no consent message applies and the consent check succeeds, the app requests it directly. It does not appear if the user opts out of all relevant choices on Google's consent screen, if the consent check cannot complete (for example offline), or if tracking requests are turned off in Settings. The app requests ads only when Google's consent allows it, and the tracking choice does not change that permission; if tracking is declined, ads are requested without the IDFA. Ad delivery also depends on availability. To review the prompt, turn on "Allow Apps to Request to Track" in Settings, delete and reinstall the app, and launch it online.

심사 기기 조건에 맞게 고치세요(예: 심사 지역이 EEA가 아니면 GDPR 문장을 빼도 됩니다).

**개인정보 처리방침** — 광고 SDK(Google AdMob)와 광고 식별자 사용을 적습니다. 문의 메일은 contact@garibong.dev.

## 4. 확인 방법

1. 기기·시뮬레이터 설정에서 "앱이 추적을 요청하도록 허용"이 켜져 있는지 확인하고, 앱을 삭제한 뒤 새로 설치해 실행합니다(ATT 상태가 미결정으로 돌아갑니다).
2. 온라인 상태에서, 다른 권한 알림 없이 앱이 앞에 있을 때 위 표의 경우별로 확인합니다. UMP가 ATT를 띄우거나 동의 확인이 성공해 직접 요청 대상이면 ATT 알림이 나타날 수 있고, 그때 문구가 기기 언어(ko/en)에 맞는지 봅니다. 설정에서 추적이 꺼져 있거나, 동의 창에서 관련 항목을 모두 거부했거나, 동의 확인이 실패했다면 알림 없이 진행되는 것이 정상입니다.
3. UMP가 광고를 허용한 상태에서 ATT **허용**과 **거부** 각각 배너·전면·리워드 광고 요청이 이뤄지는지 봅니다(테스트 광고는 대개 표시되지만, 실제 노출은 재고에 따라 달라집니다).
4. 설정 > 개인정보 보호 및 보안 > 추적에 앱이 나오는지 봅니다.
5. EEA 흐름은 UMP 디버그 설정(`debugGeography`)이나 VPN으로 확인합니다. 테스트 코드를 운영 빌드에 남기지 마세요.

참고: [Google: IDFA 메시지 표시](https://developers.google.com/admob/ios/privacy/idfa), [AdMob 도움말: IDFA 설명 메시지](https://support.google.com/admob/answer/10115027), [Apple: requestTrackingAuthorization](https://developer.apple.com/documentation/apptrackingtransparency/attrackingmanager/requesttrackingauthorization(completionhandler:)).
