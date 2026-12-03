import ExpoModulesCore
import UIKit

/// 메타 「Sharing to Stories」(iOS): 대지에 사진을 싣고 instagram-stories://share 를 연다.
/// 인스타그램이 없거나 사진을 못 읽었으면 false — JS 가 기기 공유 창으로 간다.
public class InstagramStoriesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("InstagramStories")

    AsyncFunction("shareBackgroundImage") { (fileUri: String, appId: String, _: String, promise: Promise) in
      guard
        let target = URL(string: "instagram-stories://share?source_application=\(appId)"),
        UIApplication.shared.canOpenURL(target)
      else {
        promise.resolve(false)
        return
      }
      let path = fileUri.hasPrefix("file://") ? String(fileUri.dropFirst("file://".count)) : fileUri
      guard let data = try? Data(contentsOf: URL(fileURLWithPath: path.removingPercentEncoding ?? path)) else {
        promise.resolve(false)
        return
      }
      // 인스타그램이 읽고 나면 쓸모없다. 다른 앱이 대지에서 오래 보지 않게 5분 뒤 지운다.
      UIPasteboard.general.setItems(
        [["com.instagram.sharedSticker.backgroundImage": data]],
        options: [.expirationDate: Date().addingTimeInterval(5 * 60)]
      )
      UIApplication.shared.open(target, options: [:]) { opened in
        promise.resolve(opened)
      }
    }.runOnQueue(.main)
  }
}
