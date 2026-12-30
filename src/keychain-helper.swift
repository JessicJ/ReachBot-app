import Foundation
import Security
import AppKit

func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value) {
        FileHandle.standardOutput.write(data)
    }
}
func report(_ status: OSStatus) {
    if status == errSecSuccess { emit(["ok": true]); return }
    let reason: String
    switch status {
    case errSecUserCanceled: reason = "cancelled"
    case errSecInteractionNotAllowed, errSecNotAvailable: reason = "locked"
    case errSecAuthFailed: reason = "denied"
    default: reason = "unavailable"
    }
    emit(["ok": false, "reason": reason])
}
do {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard input.count <= 131072,
          let request = try JSONSerialization.jsonObject(with: input) as? [String: String],
          let operation = request["operation"] else { throw NSError(domain: "input", code: 1) }
    if operation == "open", let value = request["url"], let url = URL(string: value),
       url.scheme == "https", url.host == "accounts.google.com" {
        emit(["ok": NSWorkspace.shared.open(url)])
    } else {
        guard let account = request["account"], !account.isEmpty else { throw NSError(domain: "input", code: 1) }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "ReachBot Gmail", kSecAttrAccount as String: account]
        if operation == "read" {
            var lookup = query
            lookup[kSecReturnData as String] = true
            lookup[kSecMatchLimit as String] = kSecMatchLimitOne
            var result: CFTypeRef?
            let status = SecItemCopyMatching(lookup as CFDictionary, &result)
            if status == errSecItemNotFound { emit(["ok": true, "missing": true]) }
            else if status == errSecSuccess, let data = result as? Data, let value = String(data: data, encoding: .utf8) {
                emit(["ok": true, "value": value])
            } else { report(status == errSecSuccess ? errSecDecode : status) }
        } else if operation == "write", let value = request["value"], let bytes = value.data(using: .utf8) {
            let update: [String: Any] = [kSecValueData as String: bytes]
            var status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
            if status == errSecItemNotFound {
                var create = query
                create[kSecValueData as String] = bytes
                create[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
                status = SecItemAdd(create as CFDictionary, nil)
            }
            report(status)
        } else if operation == "remove" {
            let status = SecItemDelete(query as CFDictionary)
            report(status == errSecItemNotFound ? errSecSuccess : status)
        } else { emit(["ok": false]) }
    }
} catch { emit(["ok": false]) }
