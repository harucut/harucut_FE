import { facingConstraint, facingFromTrack, isAppleTouchDevice, isHandheldCameraDevice } from "@/lib/cameraFacing";

describe("cameraFacing", () => {
  it("켜진 트랙의 방향을 적는다 — 후면을 요청했어도 전면이 켜졌으면 전면", () => {
    const track = { getSettings: () => ({ facingMode: "user" }) } as unknown as MediaStreamTrack;
    expect(facingFromTrack(track, "environment")).toBe("user");
  });

  it("방향을 알려 주지 않는 카메라면 요청한 방향으로 본다", () => {
    const track = { getSettings: () => ({}) } as unknown as MediaStreamTrack;
    expect(facingFromTrack(track, "environment")).toBe("environment");
    expect(facingFromTrack(undefined, "user")).toBe("user");
  });

  it("전환은 꼭(exact), 처음 켤 때는 바람으로 요청한다", () => {
    expect(facingConstraint("environment", true)).toEqual({ exact: "environment" });
    expect(facingConstraint("user", false)).toBe("user");
  });

  it("전환 단추는 휴대폰·태블릿에만 — PC 는 없다", () => {
    expect(isHandheldCameraDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(true);
    expect(isHandheldCameraDevice("Mozilla/5.0 (Linux; Android 15; SM-S921N)", 5)).toBe(true);
    // iPadOS 사파리는 맥으로 자신을 소개한다.
    expect(isHandheldCameraDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isHandheldCameraDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isHandheldCameraDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe(false);
  });

  it("공유 시트 저장은 iPhone·iPad 만 — Android 는 내려받기가 갤러리로 간다", () => {
    expect(isAppleTouchDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(true);
    expect(isAppleTouchDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isAppleTouchDevice("Mozilla/5.0 (Linux; Android 15; SM-S921N)", 5)).toBe(false);
    expect(isAppleTouchDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
  });
});
