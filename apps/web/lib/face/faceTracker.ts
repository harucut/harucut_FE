import { FACE_POINTS, type FoundFaces } from "@/lib/face/faceEngine";

/*
  얼굴마다 따로 따라간다.

  얼굴 찾기는 화면보다 늦다 — 답이 왔을 때 화면은 이미 다음 프레임이고, 느린 폰은 몇 프레임을 건너뛴다. 답을 그대로
  쓰면 움직이는 얼굴 뒤로 보정이 밀린다. 그래서 얼굴마다 움직임(이동·크기·기울기)을 재서 **그리는 순간의 자리**로 옮긴다.

  - 누가 누구인지는 답에 붙은 번호로 안다(faceFinder.ts). 사람이 여럿이어도 서로의 움직임이 섞이지 않는다.
  - 가만히 있을 때의 떨림은 앞 예측과 섞어 누르고, 움직이면 바로 따라간다.
  - 새 얼굴은 서서히 켜고, 놓친 얼굴은 잠깐 붙들었다가 서서히 끈다 — 한 프레임 놓칠 때마다 깜박이지 않게.
*/

/** 얼굴 하나. 좌표는 x·y 모두 **그림 폭**을 1로 본 값이다(가로세로 비가 달라도 거리·각도가 맞는다). */
export type FaceShape = {
  points: Float32Array;
  /** 0..1. 보정을 얼마나 거는가(켜고 끄는 사이). */
  strength: number;
};

/** 이보다 앞은 예측하지 않는다 — 멈추거나 방향을 바꾼 얼굴을 지나친다. */
const MAX_PREDICT_MS = 250;
const FADE_IN_MS = 150;
const LOST_HOLD_MS = 150;
const FADE_OUT_MS = 200;
/** 움직임을 고르게 하는 시간. 답이 자주 오면 떨림을 고르고, 드물게 오면 새로 잰 움직임을 거의 그대로 쓴다. */
const VELOCITY_SMOOTH_MS = 35;

const CHEEK_LEFT = 234;
const CHEEK_RIGHT = 454;
const FOREHEAD = 10;
const CHIN = 152;
/** 자리를 재는 점. 볼 양 끝·이마·턱의 가운데는 표정을 따라 움직이지 않는다. */
const ANCHORS = [CHEEK_LEFT, CHEEK_RIGHT, FOREHEAD, CHIN];

type Pose = { x: number; y: number; size: number; angle: number };
type Motion = { x: number; y: number; scale: number; angle: number };
type Track = {
  id: number;
  points: Float32Array;
  pose: Pose;
  /** 1ms 에 얼마나 움직이나. */
  motion: Motion;
  /** `points` 가 찍힌 시각. */
  time: number;
  bornAt: number;
  lostAt: number | null;
};

function poseOf(points: Float32Array): Pose {
  let x = 0;
  let y = 0;
  for (const id of ANCHORS) {
    x += points[id * 2] / ANCHORS.length;
    y += points[id * 2 + 1] / ANCHORS.length;
  }
  const dx = points[CHEEK_RIGHT * 2] - points[CHEEK_LEFT * 2];
  const dy = points[CHEEK_RIGHT * 2 + 1] - points[CHEEK_LEFT * 2 + 1];
  const height = Math.hypot(points[CHIN * 2] - points[FOREHEAD * 2], points[CHIN * 2 + 1] - points[FOREHEAD * 2 + 1]);
  // 옆을 보면 폭만, 숙이면 높이만 준다. 둘을 함께 봐야 고개를 돌릴 때 크기가 튀지 않는다.
  return { x, y, size: Math.max(1e-4, Math.hypot(Math.hypot(dx, dy), height)), angle: Math.atan2(dy, dx) };
}

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

function predict(track: Track, time: number): Float32Array {
  const dt = Math.min(MAX_PREDICT_MS, Math.max(0, time - track.time));
  const { pose, motion, points } = track;
  const scale = Math.exp(motion.scale * dt);
  const cos = Math.cos(motion.angle * dt) * scale;
  const sin = Math.sin(motion.angle * dt) * scale;
  const cx = pose.x + motion.x * dt;
  const cy = pose.y + motion.y * dt;
  const out = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i] - pose.x;
    const y = points[i + 1] - pose.y;
    out[i] = cx + x * cos - y * sin;
    out[i + 1] = cy + x * sin + y * cos;
  }
  return out;
}

/** 모델의 답(0..1, 폭·높이 따로)을 그림 폭 기준으로 바꾼다. `aspect` = 폭 ÷ 높이. */
function unpack({ ids, points: packed }: FoundFaces, aspect: number): { id: number; points: Float32Array }[] {
  const size = FACE_POINTS * 2;
  return ids.map((id, index) => {
    const points = packed.slice(index * size, (index + 1) * size);
    for (let i = 1; i < size; i += 2) points[i] /= aspect;
    return { id, points };
  });
}

/** 사진 한 장의 얼굴. 켜고 끄는 사이가 없다. */
export function facesInPhoto(found: FoundFaces, aspect: number): FaceShape[] {
  return unpack(found, aspect).map(({ points }) => ({ points, strength: 1 }));
}

export type FaceTracker = {
  /** `time` 에 찍힌 프레임의 답. */
  update: (found: FoundFaces, aspect: number, time: number) => void;
  /** `time` 에 그릴 얼굴들. */
  at: (time: number) => FaceShape[];
};

export function createFaceTracker(): FaceTracker {
  let tracks: Track[] = [];

  const strengthAt = (track: Track, time: number) => {
    const fadeIn = Math.min(1, Math.max(0, (time - track.bornAt) / FADE_IN_MS));
    if (track.lostAt === null) return fadeIn;
    return fadeIn * Math.min(1, Math.max(0, 1 - (time - track.lostAt - LOST_HOLD_MS) / FADE_OUT_MS));
  };

  const follow = (track: Track, seen: Float32Array, time: number): Track => {
    const dt = Math.max(1, time - track.time);
    const expected = predict(track, time);
    const expectedPose = poseOf(expected);
    const seenPose = poseOf(seen);
    // 예측에서 벗어난 만큼 새 답을 믿는다. 거의 그대로면 떨림이니 절반만, 얼굴 폭의 몇 % 만 벗어나도 거의 다.
    const drift = Math.hypot(seenPose.x - expectedPose.x, seenPose.y - expectedPose.y) / seenPose.size;
    const trust = Math.min(1, 0.5 + drift * 20);
    const points = new Float32Array(seen.length);
    for (let i = 0; i < seen.length; i += 1) points[i] = expected[i] + (seen[i] - expected[i]) * trust;
    const pose = poseOf(points);
    // 오래 놓쳤다 찾은 얼굴의 움직임은 믿을 수 없다.
    const fresh = dt > MAX_PREDICT_MS * 2;
    const trustNew = 1 - Math.exp(-dt / VELOCITY_SMOOTH_MS);
    const blend = (old: number, next: number) => (fresh ? 0 : old + (next / dt - old) * trustNew);
    return {
      id: track.id,
      points,
      pose,
      motion: {
        x: blend(track.motion.x, pose.x - track.pose.x),
        y: blend(track.motion.y, pose.y - track.pose.y),
        scale: blend(track.motion.scale, Math.log(pose.size / track.pose.size)),
        angle: blend(track.motion.angle, wrapAngle(pose.angle - track.pose.angle)),
      },
      time,
      bornAt: track.bornAt,
      lostAt: null,
    };
  };

  return {
    update(found, aspect, time) {
      const seen = new Map(unpack(found, aspect).map(({ id, points }) => [id, points]));
      const kept = tracks.map((track) => {
        const points = seen.get(track.id);
        seen.delete(track.id);
        return points ? follow(track, points, time) : { ...track, lostAt: track.lostAt ?? time };
      });
      const born = [...seen].map(([id, points]): Track => ({
        id,
        points,
        pose: poseOf(points),
        motion: { x: 0, y: 0, scale: 0, angle: 0 },
        time,
        bornAt: time,
        lostAt: null,
      }));
      tracks = [...kept, ...born].filter((track) => track.lostAt === null || strengthAt(track, time) > 0);
    },
    at(time) {
      return tracks
        .map((track) => ({ points: predict(track, time), strength: strengthAt(track, time) }))
        .filter(({ strength }) => strength > 0);
    },
  };
}
