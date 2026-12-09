import Foundation

/// Independent SDK work tokens: a late callback cannot complete a newer request.
@MainActor
final class AdWorkGate<Key: Hashable> {
    private var pending: [Key: UUID] = [:]

    func isPending(_ key: Key) -> Bool { pending[key] != nil }

    func begin(_ key: Key) -> UUID? {
        guard pending[key] == nil else { return nil }
        let token = UUID()
        pending[key] = token
        return token
    }

    @discardableResult
    func finish(_ key: Key, token: UUID) -> Bool {
        guard pending[key] == token else { return false }
        pending[key] = nil
        return true
    }

    func invalidateAll() { pending.removeAll() }
}
