/**
 * 전면·후면 카메라 고르기.
 *
 * 2026-12-01 「전면 → 전면 → 후면 이렇게 2번 눌러야」: 예전에는 `facingMode` 를 바람(ideal)으로만 요청하고,
 * 받은 카메라가 무엇이든 **요청한 방향**을 지금 방향으로 적었다. 브라우저는 바람을 해상도 바람과 함께 저울질해
 * 같은 전면 카메라를 다시 줄 수 있다 — 그러면 화면은 전면인데 기록은 후면이라, 다음 누름이 「전면」을 요청해
 * 한 번 헛돈다. 그래서 전환은 방향을 꼭(exact) 요청하고, 실제로 켜진 카메라의 방향을 트랙에서 읽어 적는다.
 */
export type CameraFacingMode = "user" | "environment";

/** 켜진 트랙이 말하는 방향. 모르는 브라우저(데스크톱 웹캠 등)면 요청한 방향으로 본다. */
export function facingFromTrack(
  track: Pick<MediaStreamTrack, "getSettings"> | undefined,
  requested: CameraFacingMode,
): CameraFacingMode {
  const facing = track?.getSettings?.().facingMode;
  return facing === "user" || facing === "environment" ? facing : requested;
}

/** 전환은 꼭 그 방향으로, 처음 켤 때는 바람으로(전면이 없는 기기도 켜지게). */
export function facingConstraint(facing: CameraFacingMode, exact: boolean): ConstrainDOMString {
  return exact ? { exact: facing } : facing;
}

/**
 * 카메라 전환 단추를 둘 기기인가 — 휴대폰·태블릿만. PC 는 카메라가 하나라 전환할 것이 없다
 * (2026-12-01 「pc 같은 곳이면 카메라 전환버튼은 없어도」). iPadOS 사파리는 맥으로 자신을 소개해 터치 지점 수로 가린다.
 */
export function isHandheldCameraDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/Android|iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** iPhone·iPad(iPadOS 사파리 포함). 공유 시트에 「이미지 저장」이 있는 기기 — lib/share.ts shouldSaveViaShareSheet. */
export function isAppleTouchDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}
