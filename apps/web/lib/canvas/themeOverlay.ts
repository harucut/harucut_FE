import { componentImageSrc } from "@/lib/canvas/componentSource";
import { loadImage } from "@/lib/canvas/loaders";
import { drawTextComponent } from "@/lib/canvas/textLayer";
import type { ThemeExportJson } from "@/lib/types/themeEditor";

type ThemeComponents = ThemeExportJson["components"];

/**
 * 프레임 꾸밈(스티커·사진·글자)을 캔버스에 그리는 한 벌.
 *
 * 비회원 기기 합성(`composeFrame.ts`)과 목록 썸네일(`renderThemePreview.ts`)이 같이 쓴다 —
 * 둘이 갈리면 저장한 프레임의 썸네일과 그 프레임으로 찍은 결과물이 어긋난다.
 * (편집 화면 위에 얹는 SVG `ThemeOverlaySvg` 와 Konva 편집 캔버스는 매체가 달라 따로 그린다.)
 */

type ComponentImageMap = Map<string, HTMLImageElement>;

/** 글자(TEXT)가 아닌 꾸밈의 그림을 주소별로 한 번씩만 받는다. 못 받은 것은 빼고 나머지를 그린다. */
export async function loadComponentImages(components: ThemeComponents): Promise<ComponentImageMap> {
  const images: ComponentImageMap = new Map();
  const sources = Array.from(
    new Set(
      components
        .filter((component) => component.type !== "TEXT")
        .map((component) => componentImageSrc(component)),
    ),
  );

  await Promise.all(
    sources.map(async (src) => {
      try {
        images.set(src, await loadImage(src));
      } catch {
        // 한 장을 못 받아도 나머지는 그린다.
      }
    }),
  );

  return images;
}

/** 꾸밈을 zIndex 순으로 그린다. 좌표는 프레임 원본 좌표다(배율은 부른 쪽이 컨텍스트에 걸어 둔다). */
export function drawThemeComponents(
  ctx: CanvasRenderingContext2D,
  components: ThemeComponents,
  images: ComponentImageMap,
) {
  [...components].sort((a, b) => a.zIndex - b.zIndex).forEach((component) => {
    const scale = component.scale ?? 1;
    const rotation = component.rotation ?? 0;
    const opacityRaw = component.styleJson?.opacity;
    const opacity =
      typeof opacityRaw === "number" ? Math.min(1, Math.max(0, opacityRaw)) : 1;

    const centerX = component.x + component.width / 2;
    const centerY = component.y + component.height / 2;

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.translate(-component.width / 2, -component.height / 2);

    if (component.type === "TEXT") {
      drawTextComponent(ctx, component.source, component.width, component.styleJson);
      ctx.restore();
      return;
    }

    const image = images.get(componentImageSrc(component));
    if (image) {
      ctx.drawImage(image, 0, 0, component.width, component.height);
    }

    ctx.restore();
  });
}
