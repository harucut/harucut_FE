import { createFaceFollower, findFaces, MAX_FACES, searchRegions, type Face, type Look, type Region } from "@/lib/face/faceFinder";

/*
  여러 명을 놓치지 않고 이어 보는가. 모델 대신 「자리의 10% 보다 작은 얼굴은 못 찾는」 가짜를 쓴다 — 진짜 모델이 그렇다.
*/
type Person = { x: number; y: number; size: number };
type Scene = Person[];
const WIDTH = 960;
const HEIGHT = 540;

function faceAt({ x, y, size }: Person): Face {
  const face = Array.from({ length: 478 }, () => ({ x, y }));
  face[234] = { x: x - size / 2, y };
  face[454] = { x: x + size / 2, y };
  face[10] = { x, y: y - size / 2 };
  face[152] = { x, y: y + size / 2 };
  return face;
}

const look: Look<Scene> = (scene, regions) =>
  regions.map((region) =>
    scene
      .filter(
        ({ x, y, size }) =>
          size >= Math.max(region.width, region.height) * 0.1 &&
          x > region.x &&
          x < region.x + region.width &&
          y > region.y &&
          y < region.y + region.height,
      )
      .map(faceAt),
  );
const centers = (faces: Face[]) => faces.map((face) => Math.round(face[0].x)).sort((a, b) => a - b);

it("찾을 자리는 그림 전체와, 빈틈없이 겹치는 확대 조각이다", () => {
  const [whole, ...tiles] = searchRegions(WIDTH, HEIGHT);
  expect(whole).toEqual({ x: 0, y: 0, width: WIDTH, height: HEIGHT });
  const covers = (x: number, y: number) =>
    tiles.some((tile: Region) => x >= tile.x && x <= tile.x + tile.width && y >= tile.y && y <= tile.y + tile.height);
  for (let x = 0; x <= WIDTH; x += 40) for (let y = 0; y <= HEIGHT; y += 40) expect(covers(x, y)).toBe(true);
});

it("사진에서는 전체로 보면 너무 작은 얼굴도 확대 조각에서 찾고, 같은 얼굴을 두 번 세지 않는다", () => {
  const scene = [{ x: 200, y: 200, size: 200 }, { x: 480, y: 270, size: 70 }, { x: 800, y: 300, size: 65 }];
  expect(centers(findFaces(look, scene, WIDTH, HEIGHT))).toEqual([200, 480, 800]);
});

it("영상에서는 멀리 있는 여러 명을 모두 찾아 같은 번호로 이어 본다", () => {
  const follow = createFaceFollower(look);
  const start = [100, 300, 500, 700, 900].map((x) => ({ x, y: 270, size: 70 }));
  let found = follow(start, WIDTH, HEIGHT, 0);
  for (let frame = 1; frame <= 60; frame += 1) {
    found = follow(start.map((person) => ({ ...person, x: person.x - frame * 0.5 })), WIDTH, HEIGHT, frame * 33);
  }
  expect(centers(found.map(({ face }) => face))).toEqual([70, 270, 470, 670, 870]);
  const ids = new Map(found.map(({ id, face }) => [id, face[0].x]));
  const next = follow(start.map((person) => ({ ...person, x: person.x - 30.5 })), WIDTH, HEIGHT, 61 * 33);
  for (const { id, face } of next) expect(Math.abs(face[0].x - ids.get(id)!)).toBeLessThan(2);
});

it("떠난 얼굴은 몇 번 기다린 뒤 잊고, 돌아오면 새 번호로 센다", () => {
  const follow = createFaceFollower(look);
  const person = [{ x: 480, y: 270, size: 200 }];
  const [first] = follow(person, WIDTH, HEIGHT, 0);
  for (let frame = 1; frame <= 5; frame += 1) expect(follow([], WIDTH, HEIGHT, frame * 33)).toEqual([]);
  let back = follow(person, WIDTH, HEIGHT, 1000);
  for (let frame = 0; back.length === 0 && frame < 5; frame += 1) back = follow(person, WIDTH, HEIGHT, 1033 + frame * 33);
  expect(back).toHaveLength(1);
  expect(back[0].id).not.toBe(first.id);
});

it("얼굴 수에는 상한이 있다", () => {
  const crowd = Array.from({ length: 12 }, (_, index) => ({ x: 40 + index * 80, y: 270, size: 70 }));
  expect(findFaces(look, crowd, WIDTH, HEIGHT)).toHaveLength(MAX_FACES);
});

// 메인 스레드에서 도는 브라우저는 찾는 동안 화면이 멈춘다(Codex 리뷰 #671).
it("시간을 다 쓰면 남은 조각을 보지 않고 그때까지 찾은 얼굴을 준다", () => {
  let now = 0;
  const clock = jest.spyOn(performance, "now").mockImplementation(() => now);
  const slow = jest.fn<Face[][], [Scene, readonly Region[]]>((scene, regions) => {
    now += 300;
    return look(scene, regions);
  });
  const scene = [{ x: 480, y: 270, size: 200 }];
  expect(centers(findFaces(slow, scene, WIDTH, HEIGHT, 500))).toEqual([480]);
  expect(slow).toHaveBeenCalledTimes(2);
  clock.mockRestore();
});
