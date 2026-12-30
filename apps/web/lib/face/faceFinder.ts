/*
  어디를 볼지 정한다. 모델은 그림을 128px 로 줄여 얼굴을 찾아서, 얼굴 폭이 그림의 10% 아래면 놓친다(2026-12-30 실측:
  8% 는 24장 중 6장, 10% 는 23장, 12% 부터 전부). 화면 전체를 그대로 주면 여럿이 찍을 때 몇 명이 빠지고 매번 달라졌다.

  - 아는 얼굴은 그 자리만 크게 잘라 한 그림에 모아 본다. 얼굴이 늘 커서 놓치지 않는다(같은 실측에서 6명까지 전부).
  - 새 얼굴은 화면 전체와 확대한 조각을 돌아가며 찾는다.
*/

export type Region = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
export type Face = readonly Point[];
/** 그림의 여러 자리를 한 번에 본다. 답은 자리마다 찾은 얼굴들이고 좌표는 그림의 픽셀이다. */
export type Look<Image> = (image: Image, regions: readonly Region[]) => Face[][];
export type FoundFace = { id: number; face: Face };

/** 한 화면에서 보정하는 얼굴 수. 일부만 보정되면 한 장 안에서 피부가 갈린다 — 네 컷 칸에 들어오는 사람 수의 넉넉한 상한. */
export const MAX_FACES = 8;
/** 아는 얼굴을 자를 때의 여백(얼굴 크기의 배수). 다음 프레임까지 움직인 만큼 들어와야 한다. */
const CROP_SCALE = 1.8;
/** 아는 얼굴이 있을 때 새 얼굴을 찾는 간격. 방금 새 얼굴을 찾았으면 일행이 더 있을 수 있으니 한 바퀴를 쉬지 않고 돈다. */
const SEARCH_INTERVAL_MS = 400;
/** 이만큼 잇따라 안 보이면 떠난 것으로 본다. */
const MAX_MISSES = 3;
/** 확대 조각의 크기(그림 긴 변의 비율)와 이웃 조각이 겹치는 비율. */
const TILE = 0.6;
const TILE_OVERLAP = 0.25;

type Box = { x: number; y: number; size: number };
type Known = { id: number; box: Box; vx: number; vy: number; time: number; misses: number };

const CHEEK_LEFT = 234;
const CHEEK_RIGHT = 454;
const FOREHEAD = 10;
const CHIN = 152;

function boxOf(face: Face): Box {
  const [left, right, top, bottom] = [CHEEK_LEFT, CHEEK_RIGHT, FOREHEAD, CHIN].map((id) => face[id]);
  return {
    x: (left.x + right.x + top.x + bottom.x) / 4,
    y: (left.y + right.y + top.y + bottom.y) / 4,
    size: Math.max(1, Math.hypot(right.x - left.x, right.y - left.y), Math.hypot(bottom.x - top.x, bottom.y - top.y)),
  };
}

const distance = (a: Box, b: Box) => Math.hypot(a.x - b.x, a.y - b.y);
/** 같은 얼굴인가. 볼을 맞댄 두 사람은 얼굴 폭의 절반 넘게 떨어진다. */
const sameFace = (a: Box, b: Box) => distance(a, b) < Math.min(a.size, b.size) * 0.4;

/** 새 얼굴을 찾을 자리들. 첫째가 그림 전체, 나머지는 멀리 있는 작은 얼굴을 위한 확대 조각이다. */
export function searchRegions(width: number, height: number): Region[] {
  const tile = Math.max(width, height) * TILE;
  const starts = (side: number) => {
    if (side <= tile) return [0];
    const count = 1 + Math.ceil((side - tile) / (tile * (1 - TILE_OVERLAP)));
    return Array.from({ length: count }, (_, index) => ((side - tile) * index) / (count - 1));
  };
  const tiles = starts(height).flatMap((y) =>
    starts(width).map((x) => ({ x, y, width: Math.min(tile, width), height: Math.min(tile, height) })),
  );
  return [{ x: 0, y: 0, width, height }, ...tiles];
}

/** 사진 한 장의 얼굴을 모두 찾는다. `budgetMs` 를 넘기면 남은 확대 조각은 보지 않고 그때까지 찾은 얼굴만 준다. */
export function findFaces<Image>(
  look: Look<Image>,
  image: Image,
  width: number,
  height: number,
  budgetMs = Infinity,
): Face[] {
  const found: { face: Face; box: Box }[] = [];
  const startedAt = performance.now();
  for (const [index, region] of searchRegions(width, height).entries()) {
    if (index > 0 && performance.now() - startedAt >= budgetMs) break;
    for (const face of look(image, [region])[0]) {
      const box = boxOf(face);
      if (!found.some((other) => sameFace(other.box, box))) found.push({ face, box });
    }
  }
  return found.slice(0, MAX_FACES).map(({ face }) => face);
}

/** 영상에서 얼굴을 이어 본다. 같은 사람은 같은 번호를 받는다. */
export function createFaceFollower<Image>(look: Look<Image>) {
  let known: Known[] = [];
  let nextId = 1;
  let nextSearch = 0;
  let searchedAt = -Infinity;
  /** 쉬지 않고 더 찾을 횟수. */
  let rush = 0;

  return (image: Image, width: number, height: number, time: number): FoundFace[] => {
    const seen = new Map<number, Face>();

    if (known.length > 0) {
      const expected = known.map(({ box, vx, vy, time: at }) => ({
        ...box,
        x: box.x + vx * (time - at),
        y: box.y + vy * (time - at),
      }));
      const answers = look(
        image,
        expected.map(({ x, y, size }) => {
          const side = size * CROP_SCALE;
          return { x: x - side / 2, y: y - side / 2, width: side, height: side };
        }),
      );
      const kept: Known[] = [];
      known.forEach((track, index) => {
        // 옆 사람이 함께 잘려 들어올 수 있다 — 있어야 할 자리에 가장 가까운 얼굴이 그 사람이다.
        const [nearest] = answers[index]
          .map((face) => ({ face, box: boxOf(face) }))
          .sort((a, b) => distance(a.box, expected[index]) - distance(b.box, expected[index]));
        if (!nearest) {
          // 놓친 동안은 움직임을 믿지 않고 마지막 자리에서 기다린다.
          if (track.misses + 1 < MAX_MISSES) kept.push({ ...track, vx: 0, vy: 0, misses: track.misses + 1 });
          return;
        }
        // 두 번호가 한 얼굴에 모였으면(서로 지나침) 먼저 온 쪽만 남긴다.
        if (kept.some((other) => seen.has(other.id) && sameFace(other.box, nearest.box))) return;
        const dt = Math.max(1, time - track.time);
        const steady = track.misses === 0;
        kept.push({
          id: track.id,
          box: nearest.box,
          vx: steady ? (nearest.box.x - track.box.x) / dt : 0,
          vy: steady ? (nearest.box.y - track.box.y) / dt : 0,
          time,
          misses: 0,
        });
        seen.set(track.id, nearest.face);
      });
      known = kept;
    }

    if (known.length < MAX_FACES && (known.length === 0 || rush > 0 || time - searchedAt >= SEARCH_INTERVAL_MS)) {
      searchedAt = time;
      rush = Math.max(0, rush - 1);
      const regions = searchRegions(width, height);
      const region = regions[nextSearch % regions.length];
      nextSearch += 1;
      for (const face of look(image, [region])[0]) {
        const box = boxOf(face);
        if (known.length >= MAX_FACES || known.some((track) => sameFace(track.box, box))) continue;
        known.push({ id: nextId, box, vx: 0, vy: 0, time, misses: 0 });
        seen.set(nextId, face);
        nextId += 1;
        rush = regions.length;
      }
    }

    return [...seen].map(([id, face]) => ({ id, face }));
  };
}
