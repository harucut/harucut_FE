import { registerRootComponent } from 'expo';
import * as ScreenOrientation from 'expo-screen-orientation';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { HarucutWebShell } from '@/components/harucut-web-shell';

/*
  앱은 세로 고정으로 시작한다 — 돌아가는 것은 촬영 화면뿐이다(lib/native-bridge.ts 의 setScreenOrientation).
  iOS 는 app.json 의 expo-screen-orientation 플러그인(initialOrientation)이 첫 화면부터 잠근다. 안드로이드는 그
  플러그인 값을 쓰지 않아(app.json orientation 이 default 라 매니페스트에 고정이 없다) 여기서 한 번 잠근다.
*/
void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);

/**
 * 앱 전체가 웹 셸 하나다. 화면은 전부 웹이 그린다(ADR-0003).
 *
 * 라우터를 두지 않는다. 화면이 하나라 옮겨 다닐 곳이 없고, 라우터가 있으면 앱 로그인 콜백
 * (`harucut://oauth2/callback`)을 경로로 알고 「없는 화면」을 띄운다. 콜백은 시스템 브라우저 세션이 직접 받는다
 * (lib/app-login.ts). `harucut://` 등록은 app.json 의 scheme 이 한다.
 */
function App() {
  return (
    <SafeAreaProvider style={{ backgroundColor: '#0B0B0C' }}>
      <HarucutWebShell />
    </SafeAreaProvider>
  );
}

registerRootComponent(App);
