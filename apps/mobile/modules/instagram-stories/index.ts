import { requireOptionalNativeModule } from 'expo';

/**
 * 인스타그램 스토리로 사진 보내기(메타 공식 「Sharing to Stories」). 웹이 할 수 없는 단 하나 — iOS 대지의 인스타그램 전용
 * 칸에 사진을 싣거나, 안드로이드 ADD_TO_STORY 인텐트에 파일 읽기 권한을 넘기는 일 — 만 네이티브가 한다.
 * 부르는 곳은 lib/native-bridge.ts 의 openInstagramStory 하나다.
 */
type InstagramStoriesNative = {
  shareBackgroundImage(uri: string, appId: string, mimeType: string): Promise<boolean>;
};

// 이 모듈이 없는 바이너리(Expo Go 등)에서도 셸이 죽지 않게 선택으로 불러온다 — 없으면 공유 창으로 간다.
const native = requireOptionalNativeModule<InstagramStoriesNative>('InstagramStories');

/** iOS 는 파일 주소(file://), 안드로이드는 content:// 주소. 인스타그램이 없거나 못 열었으면 false. */
export async function shareToInstagramStory(uri: string, appId: string, mimeType: string): Promise<boolean> {
  if (!native) return false;
  return native.shareBackgroundImage(uri, appId, mimeType);
}
