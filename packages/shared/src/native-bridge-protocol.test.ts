import { BRIDGE_CHUNK_BYTES, BRIDGE_FEATURE_VERSION, BRIDGE_VERSION } from './native-bridge-protocol';

describe('네이티브 브리지 프로토콜', () => {
  // 조각마다 btoa 를 따로 건다. 3의 배수가 아니면 중간 조각에 패딩이 붙어 셸이 이어 붙인 base64 가 깨진다.
  it('조각 크기는 3의 배수다', () => {
    expect(BRIDGE_CHUNK_BYTES % 3).toBe(0);
  });

  // 기능의 첫 판을 표에 적고 판 수를 안 올리면, 새 셸에서도 웹이 그 기능을 「모르는 셸」로 본다.
  it('지금 판은 표에 적힌 가장 높은 판이다', () => {
    expect(BRIDGE_VERSION).toBe(Math.max(...Object.values(BRIDGE_FEATURE_VERSION)));
  });
});
