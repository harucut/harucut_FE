package com.harucut.instagramstories

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * 메타 「Sharing to Stories」(안드로이드): ADD_TO_STORY 인텐트에 사진 주소(content://)와 읽기 권한을 넘긴다.
 * 인스타그램이 없으면 false — JS 가 기기 공유 창으로 간다. 설치 여부를 미리 묻지 않고 열어 본다
 * (묻는 데는 <queries> 선언이 필요하다).
 */
class InstagramStoriesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("InstagramStories")

    AsyncFunction("shareBackgroundImage") { contentUri: String, appId: String, mimeType: String ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val intent = Intent("com.instagram.share.ADD_TO_STORY").apply {
        setDataAndType(Uri.parse(contentUri), mimeType)
        setPackage("com.instagram.android")
        putExtra("source_application", appId)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      try {
        activity.startActivity(intent)
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }
  }
}
