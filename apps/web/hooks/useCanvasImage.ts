import { useEffect, useState } from "react";

/**
 * 캔버스(Konva)에 그릴 이미지를 받아 푼 뒤 돌려준다. 받는 중이거나 실패하면 null 이다.
 * 캔버스를 다시 내보낼 수 있게 언제나 `crossOrigin="anonymous"` 로 받는다.
 */
export function useCanvasImage(src: string | undefined): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ src: string; image: HTMLImageElement } | null>(null);

  useEffect(() => {
    if (!src) return;
    let active = true;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      // 큰 사진을 그리는 순간 화면이 멎지 않게 먼저 푼다. 풀기에 실패해도 그리기는 되는 일이 있어 그대로 넘긴다.
      void image
        .decode()
        .catch(() => undefined)
        .then(() => {
          if (active) setLoaded({ src, image });
        });
    };
    image.src = src;
    return () => {
      active = false;
      image.onload = null;
    };
  }, [src]);

  // 주소가 바뀐 순간 옛 그림을 내보내지 않는다.
  return loaded && loaded.src === src ? loaded.image : null;
}
