import Foundation

@main
struct AdWorkRegression {
    @MainActor static func main() {
        let consent = AdWorkGate<String>()
        let first = consent.begin("UMP")!
        precondition(consent.begin("UMP") == nil, "Concurrent consent attempts must be blocked")
        precondition(consent.finish("UMP", token: first))
        let retry = consent.begin("UMP")!
        precondition(!consent.finish("UMP", token: first), "Old completion cannot clear a retry")
        precondition(consent.finish("UMP", token: retry))

        let ads = AdWorkGate<String>()
        let interstitial = ads.begin("interstitial")!
        let rewarded = ads.begin("rewarded")!
        precondition(ads.finish("interstitial", token: interstitial))
        let refill = ads.begin("interstitial")!
        precondition(ads.isPending("rewarded"), "Refill is independent of the other load")
        ads.invalidateAll()
        precondition(!ads.finish("interstitial", token: refill))
        precondition(!ads.finish("rewarded", token: rewarded))
        print("Consent retry and independent placement token checks passed")
    }
}
