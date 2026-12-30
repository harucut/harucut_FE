# 백엔드에 요청할 것

**백엔드에 남은 요청은 이 문서만 갖는다.** 다른 문서에 옮겨 적으면 풀린 항목이 한쪽에만 지워진다.
풀린 요청은 여기서 지운다 — 계약은 [backend-contract.md](./backend-contract.md)와 백엔드 저장소의
`docs/api/openapi.generated.json` 이 갖고, 예전 요청문은 git 이력에 있다.

상태 확인: 2026-12-30, 백엔드 `06647cb` 의 계약 산출물(경로 153개)과 대조.

## 지금 막는 것

없다.

## 요금제를 다시 열 때 필요한 것

요금제는 2026-11-29 결정으로 숨겼다. 다시 여는 순서는
[release/launch-status.md](./release/launch-status.md) 「요금제를 다시 열 때」가 갖는다. 백엔드 몫은 둘이다.

1. **등급별 한도 적용.** `PlanTier` 세 등급이 모두 무제한이다.
2. **보관 기간 필드.** `SubscriptionUsageResponse` 는 필드 다섯이 전부 프레임 개수다. 서버가 며칠 뒤에
   지우는지 화면이 알 길이 없어 정적 표에 의존한다.

## 받았는데 프론트가 아직 안 쓰는 것

- **`FrameResponse.updatedAt`·`version`.** 다른 기기에서 프레임을 고친 것을 알아내려고 요청했던 값이다.
  `version` 은 편집기 저장 충돌(`FRAME-002`)에만 쓴다. 합성 멱등키는 여전히 내용 지문
  (`buildFrameContentKey`)으로 정한다. 남는 구멍은 [backend-contract.md](./backend-contract.md) D-4 에 있다.

## 첫 출시 범위에서 뺀 것

2026-11-02 에 뺐다. 다시 꺼낼 때 그때의 계약부터 확인한다.

- 행사 삭제, CMS 의 합성 재처리
- 고객 승인·의견, 부스 재배정·중지
- 부스 기기가 지금 어느 게시본을 쓰는지 표시
- 자유 사진 칸의 칸별 촬영 비율
