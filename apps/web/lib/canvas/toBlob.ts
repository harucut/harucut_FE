/**
 * 사진을 JPEG 로 구울 때의 품질. 촬영본·갤러리에서 불러온 사진·서버로 올리는 칸·HEIC 변환본이
 * 같은 값을 쓴다 — 뒤 단계가 어디서 온 사진인지 구분하지 않게, 결과물의 결이 갈리지 않게.
 */
export const PHOTO_JPEG_QUALITY = 0.92;

/** 캔버스를 굽는다. 브라우저가 못 구우면 null — 실패를 부른 쪽이 자기 방식으로 다룰 때 쓴다. */
export function canvasToBlobOrNull(canvas: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}

/** 캔버스 인코딩 실패를 빈 파일 성공으로 처리하지 않는다. PNG는 투명도를 보존한다. */
export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("이미지를 만들지 못했어요."));
      else resolve(blob);
    }, type, quality);
  });
}
