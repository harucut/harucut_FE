import { FACE_POINTS, type FoundFaces } from "@/lib/face/faceEngine";
import { createFaceTracker, facesInPhoto, type FaceShape } from "@/lib/face/faceTracker";

const ASPECT = 16 / 9;

/** 폭 0.1 짜리 얼굴들. x 는 그림 폭 기준 0..1. */
function found(people: { id: number; x: number }[]): FoundFaces {
  const points = new Float32Array(people.length * FACE_POINTS * 2);
  people.forEach(({ x }, index) => {
    for (let i = 0; i < FACE_POINTS; i += 1) {
      points[(index * FACE_POINTS + i) * 2] = x;
      points[(index * FACE_POINTS + i) * 2 + 1] = 0.5;
    }
    const at = (id: number) => (index * FACE_POINTS + id) * 2;
    points[at(234)] = x - 0.05;
    points[at(454)] = x + 0.05;
    points[at(10) + 1] = 0.5 - 0.05 * ASPECT;
    points[at(152) + 1] = 0.5 + 0.05 * ASPECT;
  });
  return { ids: people.map(({ id }) => id), points };
}
const xOf = (face: FaceShape) => (face.points[234 * 2] + face.points[454 * 2]) / 2;

it("답이 늦게 와도 그리는 순간의 자리로 옮긴다", () => {
  const tracker = createFaceTracker();
  const position = (time: number) => 0.2 + time * 0.0003;
  for (let time = 0; time <= 600; time += 60) tracker.update(found([{ id: 1, x: position(time) }]), ASPECT, time);
  const [face] = tracker.at(680);
  expect(Math.abs(xOf(face) - position(680))).toBeLessThan(0.003);
});

it("여러 명의 움직임이 서로 섞이지 않는다", () => {
  const tracker = createFaceTracker();
  for (let time = 0; time <= 600; time += 60) {
    tracker.update(found([{ id: 1, x: 0.2 + time * 0.0003 }, { id: 2, x: 0.8 - time * 0.0003 }, { id: 3, x: 0.5 }]), ASPECT, time);
  }
  const [right, left, still] = tracker.at(650).map(xOf);
  expect(right).toBeCloseTo(0.2 + 650 * 0.0003, 2);
  expect(left).toBeCloseTo(0.8 - 650 * 0.0003, 2);
  expect(still).toBeCloseTo(0.5, 3);
});

it("새 얼굴은 서서히 켜고, 한 번 놓친 얼굴은 깜박이지 않으며, 떠난 얼굴은 서서히 끈다", () => {
  const tracker = createFaceTracker();
  tracker.update(found([{ id: 1, x: 0.5 }]), ASPECT, 0);
  expect(tracker.at(75)[0].strength).toBeCloseTo(0.5);
  tracker.update(found([{ id: 1, x: 0.5 }]), ASPECT, 300);
  expect(tracker.at(300)[0].strength).toBe(1);
  tracker.update(found([]), ASPECT, 333);
  expect(tracker.at(366)[0].strength).toBe(1);
  expect(tracker.at(583)[0].strength).toBeCloseTo(0.5);
  expect(tracker.at(800)).toEqual([]);
});

it("사진의 얼굴은 바로 켜져 있다", () => {
  expect(facesInPhoto(found([{ id: 0, x: 0.3 }, { id: 1, x: 0.7 }]), ASPECT).map(({ strength }) => strength)).toEqual([1, 1]);
});
