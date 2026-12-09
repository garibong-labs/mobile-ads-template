import GoogleMobileAds
import OSLog
import UIKit
import UserMessagingPlatform

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = AdsScreen()
        self.window = window
        window.makeKeyAndVisible()
    }
}

@MainActor
final class AdsScreen: UIViewController, BannerViewDelegate, FullScreenContentDelegate {
    private let log = Logger(subsystem: "org.example.mobileadstemplate", category: "ads")
    private let stack = UIStackView()
    private let status = UILabel()
    private let counter = UILabel()
    private let privacy = UIButton(type: .system)
    private let adaptiveSlot = UIView()
    private let rectangleSlot = UIView()
    private var adaptiveWidth: CGFloat = 0
    private var adaptive: BannerView?
    private var rectangle: BannerView?
    private var interstitial: InterstitialAd?
    private var rewarded: RewardedAd?
    private let consentWork = AdWorkGate<Bool>()
    private let placementWork = AdWorkGate<Placement>()
    private var preloadTasks: [Placement: Task<Void, Never>] = [:]
    private enum Placement: CaseIterable { case interstitial, rewarded }
    private var started = false
    private var sdkStarting = false
    private var consentStarted = false
    private var adAccess = false
    private var privacyInProgress = false
    private var shownAd: (any FullScreenPresentingAd)?
    private var showing: Bool { shownAd != nil }
    private var score = 0
    private var rewards = 0
    private var granted = false

    private func setting(_ key: String) -> String? { Bundle.main.object(forInfoDictionaryKey: key) as? String }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let scroll = UIScrollView()
        scroll.translatesAutoresizingMaskIntoConstraints = false
        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.axis = .vertical
        stack.spacing = 12
        view.addSubview(scroll)
        scroll.addSubview(stack)
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            stack.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 16),
            stack.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -16),
            stack.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor, constant: 8),
            stack.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor, constant: -8),
            stack.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -16),
        ])
        let title = UILabel()
        title.font = .preferredFont(forTextStyle: .title1)
        title.text = "Mobile Ads · \(setting("AdsMode") ?? "off")"
        for label in [title, counter, status] {
            label.adjustsFontForContentSizeCategory = true
            label.numberOfLines = 0
            stack.addArrangedSubview(label)
        }
        status.text = "광고 설정 확인 중 · 기본 기능은 사용할 수 있어요."
        updateCounter()
        addButton("기본 기능: 점수 +1") { [weak self] in self?.score += 1; self?.updateCounter() }
        stack.addArrangedSubview(adaptiveSlot)
        adaptiveSlot.isHidden = true
        addButton("전면 광고 보기") { [weak self] in self?.showAd(reward: false) }
        addButton("리워드 광고 보기 · 보상 +1") { [weak self] in self?.showAd(reward: true) }
        addButton("광고 다시 준비") { [weak self] in self?.retry() }
        privacy.setTitle("광고 개인정보 설정", for: .normal)
        privacy.addAction(UIAction { [weak self] _ in self?.openPrivacy() }, for: .touchUpInside)
        privacy.isHidden = true
        stack.addArrangedSubview(privacy)
        stack.addArrangedSubview(rectangleSlot)
        rectangleSlot.isHidden = true
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !consentStarted else { return }
        consentStarted = true
        refreshConsent()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if adAccess { loadAdaptiveIfNeeded() }
    }

    private func addButton(_ text: String, action: @escaping () -> Void) {
        let button = UIButton(type: .system)
        button.setTitle(text, for: .normal)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        button.addAction(UIAction { _ in action() }, for: .touchUpInside)
        stack.addArrangedSubview(button)
    }

    private func updateCounter() { counter.text = "점수 \(score) · 보상 \(rewards)" }

    private func refreshConsent() {
        guard let token = consentWork.begin(true) else { return }
        status.text = "광고 설정 확인 중 · 기본 기능은 사용할 수 있어요."
        Task {
            defer { consentWork.finish(true, token: token) }
            do {
                try await ConsentInformation.shared.requestConsentInfoUpdate(with: RequestParameters())
                guard view.window != nil else { return }
                try await ConsentForm.loadAndPresentIfRequired(from: self)
            } catch { /* check SDK's last known eligibility below */ }
            applyConsent()
        }
    }

    private func openPrivacy() {
        guard !privacyInProgress, !consentWork.isPending(true), !showing, presentedViewController == nil else { return }
        privacyInProgress = true
        privacy.isEnabled = false
        pauseAds()
        Task {
            do { try await ConsentForm.presentPrivacyOptionsForm(from: self) } catch { /* eligibility checked below */ }
            // Do not wait for a second network request after closing the privacy form.
            privacyInProgress = false
            privacy.isEnabled = true
            applyConsent()
        }
    }

    private func applyConsent() {
        let consent = ConsentInformation.shared
        privacy.isHidden = consent.privacyOptionsRequirementStatus != .required
        guard consent.canRequestAds else {
            pauseAds()
            status.text = "광고 요청 불가 · 기본 기능은 계속 사용할 수 있어요."
            return
        }
        Task {
            guard !sdkStarting else { return }
            if !started {
                sdkStarting = true
                _ = await MobileAds.shared.start()
                started = true
                sdkStarting = false
            }
            guard !privacyInProgress, ConsentInformation.shared.canRequestAds else { return }
            adAccess = true
            prepareAds()
        }
    }

    private func pauseAds() {
        adAccess = false
        placementWork.invalidateAll()
        preloadTasks.values.forEach { $0.cancel() }
        preloadTasks.removeAll()
        interstitial = nil
        rewarded = nil
        adaptive?.removeFromSuperview()
        rectangle?.removeFromSuperview()
        adaptive = nil
        rectangle = nil
        adaptiveWidth = 0
        adaptiveSlot.isHidden = true
        rectangleSlot.isHidden = true
    }

    private func retry() {
        guard !showing, !privacyInProgress else { return }
        guard !consentWork.isPending(true) else { return }
        guard adAccess else { refreshConsent(); return }
        pauseAds()
        applyConsent()
    }

    private func prepareAds() {
        loadAdaptiveIfNeeded()
        if rectangle == nil, stack.bounds.width >= 300, let id = setting("RectangleID") {
            rectangle = makeBanner(size: AdSizeMediumRectangle, id: id, slot: rectangleSlot)
        }
        preload()
    }

    private func loadAdaptiveIfNeeded() {
        let width = floor(stack.bounds.width)
        guard width > 0, width != adaptiveWidth, let id = setting("AdaptiveID") else { return }
        adaptive?.removeFromSuperview()
        adaptiveSlot.isHidden = true
        adaptiveWidth = width
        adaptive = makeBanner(size: currentOrientationAnchoredAdaptiveBanner(width: width), id: id, slot: adaptiveSlot)
    }

    private func makeBanner(size: AdSize, id: String, slot: UIView) -> BannerView {
        let banner = BannerView(adSize: size)
        banner.frame.size = size.size
        banner.adUnitID = id
        banner.rootViewController = self
        banner.delegate = self
        banner.translatesAutoresizingMaskIntoConstraints = false
        slot.addSubview(banner)
        NSLayoutConstraint.activate([
            banner.centerXAnchor.constraint(equalTo: slot.centerXAnchor),
            banner.topAnchor.constraint(equalTo: slot.topAnchor),
            banner.widthAnchor.constraint(equalToConstant: size.size.width),
            banner.heightAnchor.constraint(equalToConstant: size.size.height),
        ])
        let height = slot.heightAnchor.constraint(equalToConstant: size.size.height)
        height.priority = .defaultHigh
        // Deactivate the previous width-dependent height when rebuilding this slot.
        slot.constraints.filter { $0.identifier == "AdSlotHeight" }.forEach { $0.isActive = false }
        height.identifier = "AdSlotHeight"
        height.isActive = true
        banner.load(Request())
        return banner
    }

    func bannerViewDidReceiveAd(_ bannerView: BannerView) {
        if adAccess && (bannerView === adaptive || bannerView === rectangle) { bannerView.superview?.isHidden = false }
    }

    func bannerView(_ bannerView: BannerView, didFailToReceiveAdWithError error: Error) {
        let code = (error as NSError).code
        log.info("Banner load failed (code \(code, privacy: .public))")
        bannerView.superview?.isHidden = true
    }

    private func preload() {
        guard adAccess, !showing else { return }
        for placement in Placement.allCases {
            let id: String?
            switch placement {
            case .interstitial: id = interstitial == nil ? setting("InterstitialID") : nil
            case .rewarded: id = rewarded == nil ? setting("RewardedID") : nil
            }
            guard let id, let token = placementWork.begin(placement) else { continue }
            preloadTasks[placement] = Task { [weak self] in
                guard let self else { return }
                switch placement {
                case .interstitial:
                    let ad = try? await InterstitialAd.load(with: id, request: Request())
                    guard placementWork.finish(placement, token: token) else { return }
                    interstitial = ad
                case .rewarded:
                    let ad = try? await RewardedAd.load(with: id, request: Request())
                    guard placementWork.finish(placement, token: token) else { return }
                    rewarded = ad
                }
                preloadTasks[placement] = nil
                updateAdStatus()
            }
        }
        updateAdStatus()
    }

    private func updateAdStatus() {
        let interstitialStatus = interstitial != nil ? "준비됨" : (placementWork.isPending(.interstitial) ? "준비 중" : "준비 안 됨")
        let rewardedStatus = rewarded != nil ? "준비됨" : (placementWork.isPending(.rewarded) ? "준비 중" : "준비 안 됨")
        status.text = "전면 \(interstitialStatus) · 리워드 \(rewardedStatus)"
    }

    private func showAd(reward: Bool) {
        guard !showing, adAccess, !privacyInProgress, presentedViewController == nil else { return }
        if reward, let ad = rewarded {
            rewarded = nil
            shownAd = ad
            granted = false
            ad.fullScreenContentDelegate = self
            ad.present(from: self) { [weak self, weak ad] in
                guard let self, let ad, self.shownAd === ad, !self.granted else { return }
                self.granted = true
                self.rewards += 1
                self.updateCounter()
            }
        } else if !reward, let ad = interstitial {
            interstitial = nil
            shownAd = ad
            ad.fullScreenContentDelegate = self
            ad.present(from: self)
        } else {
            status.text = "광고가 아직 준비되지 않았어요. 기본 기능은 사용할 수 있어요."
        }
    }

    func adDidDismissFullScreenContent(_ ad: FullScreenPresentingAd) { finishAd(ad) }
    func ad(_ ad: FullScreenPresentingAd, didFailToPresentFullScreenContentWithError error: Error) { finishAd(ad) }

    private func finishAd(_ ad: any FullScreenPresentingAd) {
        guard shownAd === ad else { return }
        shownAd = nil
        preload()
    }
}
