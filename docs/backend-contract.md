# 백엔드 계약 — 스펙에서 읽히지 않는 것

경로·필드·에러 코드의 원본은 백엔드 저장소의 `docs/api/openapi.generated.json` 과
`docs/api/error-codes.generated.json` 이다. 대조는 `scripts/check_backend_contract.py` 가 한다
([README 「계약이 어긋났는지 기계로 확인한다」](./README.md#계약이-어긋났는지-기계로-확인한다)).
이 문서에는 **직접 호출해 봐야 알 수 있던 것**만 적는다. 절마다 적힌 날짜가 그때 잰 값이다.

---

## 토큰

access JWT payload:

```json
{"sub":"kf5gic0WyJsx","iss":"Harucut","iat":…,"exp":…,
 "type":"ACCESS","role":"ROLE_USER","status":"ACTIVE"}
```

refresh 는 `{sub, iss, iat, exp, type:"REFRESH"}` — `role`·`status` 가 없다.

**`status` 가 토큰에 박혀 있다.** 서버는 이 클레임으로 인가한다. 발급 시점의 값이므로
DB 상태가 바뀌어도 **토큰을 새로 받기 전까지는 옛 상태로 동작한다.** 아래 탈퇴/복구 표가 전부 이것 때문이다.

변경점 #1(AUTH-011)은 실제로 적용돼 있다 — 확인함:

| 보낸 것 | 결과 |
|---|---|
| `Cookie: accessToken=<refresh>` | 401 `AUTH-011` |
| `Authorization: Bearer <refresh>` | 401 `AUTH-011` |
| `Authorization: Bearer <access>` | **200** (헤더 폴백은 살아 있다) |

Redis 키: `REFRESH_TOKEN:USER:<userId>`. reissue 하면 이전 refresh 가 `REFRESH_GRACE:<jwt>` 로 남는다(회전 유예).

---

## 탈퇴 요청 → 복구 생애주기 (실측)

| 단계 | 결과 |
|---|---|
| `DELETE /api/harucut/exit` | 200. 쿠키 둘 다 `Max-Age=0` 삭제. Redis refresh 키 삭제 |
| exit 직후 **기존** access 토큰으로 일반 API | **200 통과** (토큰 status 가 아직 ACTIVE) |
| 재로그인 | 200 `{"userStatus":"DELETED_REQUESTED"}`, **쿠키는 정상 발급** |
| 그 토큰으로 일반 API | **403 `GEN-021`** |
| 그 토큰으로 `GET /api/auth/status` | **200** `{"userStatus":"DELETED_REQUESTED"}` — 열려 있다 |
| 그 토큰으로 `POST /api/harucut/reissue` | 200. 단 새 토큰도 status 는 그대로 DELETED_REQUESTED |
| `POST /api/harucut/reactivate` | 200. **Set-Cookie 없음** + **Redis refresh 키 삭제** |
| reactivate 직후 같은 토큰으로 일반 API | **403 `GEN-021`** |
| reactivate 직후 `reissue` | **401 `AUTH-011`** (Redis 키가 지워져서) |
| reactivate 후 **재로그인** | 200 `ACTIVE`, 일반 API **200** |
| reactivate 두 번째 호출 | 400 `AUTH-007` |

### ⇒ 백엔드 문서의 지침 하나는 이 흐름에서 틀리다

문서: *"GEN-021 을 받아도 로그아웃시키지 말 것 — 토큰은 여전히 유효하다."*

탈퇴 취소를 **하기 전까지는** 맞다(그래서 복구 안내 화면으로 보낼 수 있다).
그러나 **`reactivate` 에 성공한 뒤에는 세션을 되살릴 방법이 없다.**
새 쿠키를 안 주고, reissue 마저 막힌다. 계정은 DB 상 복구됐는데 손에 든 토큰은 계속 403 이다.

**→ reactivate 성공 뒤에는 반드시 새 세션을 받아야 한다.**
이메일 로그인은 방금 입력받은 자격증명으로 재로그인하면 되고(사용자는 눈치채지 못한다),
소셜 로그인은 자격증명이 없으므로 소셜 인가를 다시 태워야 한다.

---

## 응답 봉투

```json
{"code":"GEN-000","status":200,"data":{ … }}
```

성공 코드는 **`GEN-000`**. `null` 필드는 응답에서 생략된다(`data` 없는 200 이 흔하다).
에러는 `{"code":"GEN-021","status":403,"message":"Access denied."}`.

---

## 에러 코드

목록은 여기 적지 않는다 — 백엔드의 `docs/api/error-codes.generated.json` 이 원본이고, 문구표
(`packages/shared/src/api-error-messages.ts`)와 1:1 인지는 계약 검사의 C 가 본다.

### 클라이언트가 만드는 코드는 서버 코드가 아니다 (`CLIENT-*`)

화면이 받는 `code` 에는 서버가 낸 적 없는 값이
섞인다 — 프론트가 스스로 만들어 붙이는 코드다. 그래서 접두사를 `CLIENT-` 로 갈라 둔다.
서버 네임스페이스(`GEN-` 등)를 빌려 쓰면 서버 코드인 척하면서 어느 대조에도 걸리지 않는다.

**목록의 소유자는 `scripts/check_backend_contract.py` 의 `CLIENT_ONLY_CODES` 다** —
아래 표는 그 사본이므로, 코드를 새로 만들면 거기와 문구표를 고치고 여기를 맞춘다.

| 코드 | 상태 | 만드는 곳 | 언제 |
|---|---|---|---|
| `CLIENT-001` | 503 | [`apps/web/lib/clientApi.ts`](../apps/web/lib/clientApi.ts) | 401 뒤 액세스 토큰 재발급이 **일시적으로** 실패(5xx·네트워크). 최초 401 을 그대로 올리면 화면이 `AUTH-012`("로그인이 만료됐어요")를 읽어 멀쩡한 세션을 재로그인시킨다 |
| `CLIENT-002` | 500 | [`apps/web/app/api/client/_proxy.ts`](../apps/web/app/api/client/_proxy.ts) | `NEXT_PUBLIC_BASE_URL` 이 없거나 무효해서 upstream URL 자체를 만들지 못했다. **요청이 나가지도 않았다** |
| `CLIENT-003` | 502 | 같은 파일 | Next 서버가 백엔드에 닿지 못했다(`fetch` 가 던짐). **백엔드는 이 요청을 본 적이 없다** |
| `CLIENT-004` | 없음 | [`apps/web/lib/clientApi.ts`](../apps/web/lib/clientApi.ts) | 브라우저가 Next 서버에조차 닿지 못했다(브라우저의 `fetch` 가 던짐). 응답이 없었으니 상태를 지어내지 않는다 |
| `CLIENT-005` | 403 | [`apps/web/app/api/client/_proxy.ts`](../apps/web/app/api/client/_proxy.ts) | 다른 사이트가 시킨 상태 변경 요청(GET 이 아닌 것)을 막았다. **백엔드로 보내지 않았다.** 프록시가 쿠키를 싣고 본문을 JSON 으로 고쳐 보내서, 막지 않으면 남의 사이트의 `text/plain` 폼이 로그인까지 닿는다(로그인 CSRF) |
| `CLIENT-006` | 400 | `apps/web/app/api/client/_proxy.ts` | frameId·mediaId·jobId가 양의 64비트 정수가 아니면 백엔드로 보내지 않는다 |

`CLIENT-005` 판정: `Sec-Fetch-Site` 가 `same-origin`·`none` 이 아니면 막는다 — 하위 도메인
(`same-site`)도 남이다. 그 헤더가 없으면(구형 브라우저, https 가 아닌 LAN 개발 주소) `Origin` 을
브라우저가 부른 주소와 맞춘다 — `req.url` 은 자체 호스팅 Next 에서 늘 `localhost` 라 쓰지 않는다.

`CLIENT-002`·`CLIENT-003` 은 커밋 `7593408` 전까지 `GEN-500`·`GEN-502` 로 나갔다.
서버 enum 에 없는 코드라 문구표에 걸리지 않았고, 그래서 화면은 호출부 폴백을 띄웠다 —
로그인 화면이라면 백엔드가 죽은 것을 **"이메일 또는 비밀번호가 올바르지 않아요"** 라고 말했다
(`app/login/page.tsx` 가 그 문장을 폴백으로 넘긴다).

지켜야 할 두 가지:

- **문구표에 짝이 있어야 한다.** 표의 코드는 전부 `packages/shared/src/api-error-messages.ts`
  의 「클라이언트 자체 코드」 블록에 있다. 없는 코드를 내면 위 폴백 사고가 그대로 재현된다.
  프록시 쪽은 상수를 import 하지 않고 문자열로만 맞춰 두므로, 코드 이름을 바꾸면 두 파일을
  같은 커밋에서 고친다.
  회귀 고정: `app/api/client/_proxy.test.ts` 의
  "only invents codes that the shared message table can translate".
- **대조에서 빼야 한다.** `scripts/check_backend_contract.py` 의 `CLIENT_ONLY_CODES` 가
  C 절에서 이 코드들을 FE 집합에서 덜어낸 뒤 서버 enum 과 비교한다. 거기 등록하지 않으면
  "서버에 없는 죽은 코드" 로 센다.

---

## 스키마 — 우리 타입과 다른 것

| 항목 | 우리 가정 | 실제 |
|---|---|---|
| `UserInfoResponse.id` | `number` | **`string`** (`"kf5gic0WyJsx"`) |
| `GET /api/auth/user/media` | — | **페이지 래퍼** `{content,totalElements,totalPages,number,size}`. `month=YYYY-MM`(KST) 필터는 BE #89(2026-12-04 운영) — 모르는 서버는 무시하고 FE 가 그 달만 고른다. 검색 `title`(이름 부분 일치, 대소문자 무시)·`startDate`·`endDate`(YYYY-MM-DD, KST, 양 끝 포함)는 BE #91(2026-12-04 운영), 모두 AND. 시작>종료 400 `GEN-002`, 날짜 형식 오류 400 **`GEN-005`**(FE 는 보내기 전에 막는다) |
| `GET /api/notices` | — | 같은 페이지 래퍼 |
| `GET /api/auth/user/frame` | — | 평평한 배열 |
| `UserMediaResponse` | — | `thumbnailUrl`·`viewUrl` **신규**. `displayname`(소문자)·`originalFileName` 은 계약에 **없다** |
| `FrameResponse` | — | `cellCutouts: boolean[]` **신규** |
| `FrameCreateRequest` | — | `previewKey` **필수** (title·frameType·background 도 필수) |
| `ComponentRequest` | `key`/`style` | `id: string`, `renderedKey`, `styleJson` |
| `ComposeRequest` | — | 필드 **넷**. `frameId`·`sourceKeys[]`·`idempotencyKey` 필수 + `backgroundColor` 선택(`^#[0-9a-fA-F]{6}$`) — 「배경색은 요청에 실어 보낸다」 절 |
| `PresignedUploadRequest.type` | — | `PROFILE\|FRAME\|FRAME_COMPONENT\|FOURCUT_SOURCE` |
| `POST /api/auth/user/media` | 있다고 가정 | **없다 → 405 `GEN-041`** |

옛 업로드 타입 `FOURCUT_PHOTO` 는 **400 `GEN-006`** 으로 거부된다. 개명은 이미 끝났다.

---

# 서버 합성 전환 (2026-08-20 실측·구현)

## 기본 프레임 = 시스템 프레임

기본 프레임 4종은 **서버가 기동할 때 채운다**(BE `SystemFrameSeeder`, 2026-11-23 운영 시드 확인). 회원 사진은
언제나 서버가 만들어 기록에 남는다 — 브라우저 합성으로 대신하던 폴백은 2026-11-15 에 걷었다.

`compose` 의 `frameId` 는 **내 프레임이거나 시스템 프레임**이어야 한다.
시스템 프레임은 관리자(`POST /api/admin/frames`, ROLE_ADMIN)가 만들고,
스웨거 말대로 **요금제 한도·보관 기간을 받지 않아 BASIC 계정 목록에도 항상 보인다.**

로컬에 4종을 등록해 확인했다. 반환 캔버스 크기가 `constants/frameLayouts.ts` 와 정확히 같다:

| frameType | canvas | 우리 FrameId |
|---|---|---|
| CLASSIC | 2000×6000 | classic-4 |
| WIDE | 6000×4000 | wide-4 |
| GRID | 4000×6000 | grid-4 |
| POLAROID | 4000×6000 | polaroid-4 |

슬롯 좌표는 백엔드 `FrameType.layout`(`Slot(x,y,w,h)` 4개)에 박혀 있다 —
프레임에 PHOTO 컴포넌트를 넣지 않아도 된다(`components: []` 로 등록해도 합성된다).

**id 를 코드에 박지 않는다.** 환경마다 다르므로 목록에서 `frameType` 으로 찾는다
(`lib/fourcutCompose.ts`의 `resolveComposeFrame`). 같은 종류가 여럿이면 **가장 먼저 등록된 것**을 쓴다 —
최신순 목록의 첫 번째를 집으면 프레임을 하나 더 올리는 순간 결과물이 조용히 바뀐다.

## 결과가 우리 미리보기와 픽셀 단위로 같다

색이 다른 4장을 CLASSIC 으로 합성해 결과 PNG 를 디코드하고 슬롯 중심을 찍었다.
`frameLayouts.ts` classic-4(left=150, top=200, imgW=1700, imgH=1200, gap=80) 기준으로
네 지점 색과 순서가 모두 일치했고, 모서리는 프레임 `background` 색 그대로였다
(`#FFFFFF` → rgb(255,255,255), `#1ed760` → rgb(30,215,96)).

## 필터는 프론트가 굽는다

스웨거가 `sourceKeys` 설명에 못박아 뒀다:
> ⚠️ **필터(흑백·밝게 등)는 올리기 전에 픽셀에 구워 넣어야 한다. 서버는 필터를 모른다.**

그래서 `lib/fourcutCompose.ts` 가 고른 4장을 **슬롯 크기로 자르고 필터를 입혀** JPEG 으로 올린다.
슬롯과 같은 비율·크기로 올리면 서버의 cover 배치가 1:1 이 되어 미리보기와 어긋날 여지가 없다.
(PNG 가 아니라 JPEG 인 이유: 슬롯 하나가 4MP까지 가서 PNG면 10MB 업로드 제한에 걸린다)

## 합성 실패 사유(`failureReason`)는 화면에 그대로 쓸 수 없다 (2026-09-07 `/v3/api-docs` 재확인)

개인 합성 폴링 응답(`GET /api/auth/user/media/compose/{jobId}`)에는 `jobId`와 `status`가 있다.
`DONE`에는 `mediaId`가 붙는다. 소유자가 현재 열람할 수 있는 결과에 한해
`viewUrl`과 보관함의 현재 `displayName`도 내려준다. 웹은 이 URL로 결과를 표시한다.
구버전 서버가 URL을 생략하면 기존 보관함 조회 경로를 사용한다. `FAILED`에는 실패 사유와, 기록된 경우 `failureCode`가 붙는다.

그 `failureReason` 설명에 스웨거가 이렇게 못박아 뒀다:

> 실패 사유. **`FAILED` 일 때만 실린다.** 사용자에게 그대로 보여줄 문구는 아니다

사람에게 읽히라고 만든 값이 아니라는 뜻이다. 게다가 스웨거가 든 예시 값 자체가 한국어라
(`"원본 이미지를 읽을 수 없습니다"`) **"한국어면 우리 문구"** 식 관문으로도 못 거른다 —
`apiError.ts` 가 `GEN-003` 의 `data[].message` 를 가려 쓰는 그 방법이 여기서는 통하지 않는다.

그래서 프론트는 이 값을 통째로 버린다. `lib/composeApi.ts` 가 `FAILED` 를 보면
`ComposeFailedError(job.failureReason)` 로 던지고, `lib/fourcutCompose.ts` 의
`describeComposeFailure` 는 그것을 화면 문구로 옮기지 않는다 — 원문은 개발 빌드의 콘솔에만 남긴다.

문구는 `failureCode` 로 고른다(`FAILED` 일 때만 온다). 표의 소유자는 `lib/composeFailure.ts` 다 — 따로 할 말이
있는 코드만 두고, 모르는 값·키 없음은 기본 문구로 간다.

## 합성 원본은 서버가 지운다

올린 원본(`FOURCUT_SOURCE`)은 합성에 쓰이지 않으면 **24시간 뒤** 서버가 지운다. 합성이 접수되면 그 작업이 원본을
맡아 성공·최종 실패 때 지운다(BE `FileController`·`ComposeService`). 그래서 프론트는 같은 멱등키로 다시 올 때
이미 올린 key 를 **23시간만** 믿는다(`lib/fourcutCompose.ts` 의 `SOURCE_REUSE_MS`).

## 배경색은 요청에 실어 보낸다 (2026-09-01 스키마 재확인)

`ComposeRequest` 의 필드는 **넷**이다. `frameId`·`sourceKeys`·`idempotencyKey` 가 필수이고
**`backgroundColor` 가 선택**으로 하나 더 있다(`pattern: ^#[0-9a-fA-F]{6}$`).
직접 보려면 `curl -s http://localhost:8080/v3/api-docs | jq '.components.schemas.ComposeRequest'`.

스웨거가 그 자리에 못박아 둔 세 가지 — 프론트가 지켜야 한다:

- **단색(`COLOR`) 배경 프레임에서만** 쓸 수 있다. 이미지 배경 프레임에 보내면 400 이다.
- 생략하면 프레임에 저장된 배경 그대로 합성한다.
- ⚠️ **같은 `idempotencyKey` 로 색만 바꿔 다시 보내면 무시된다** — 기존 작업이 그대로
  재생된다. 색을 바꿨으면 멱등키도 새로 잡아야 한다.

`lib/fourcutCompose.ts` 가 보낸다. 꾸민 프레임이면 색을 빼고 저장된 배경을 쓰고, 그래도 이미지 배경이라 400 이면
색만 빼고 한 번 더 보낸다(`submitCompose`).

## 프레임 저장 형식 실측 (2026-08-21, 로컬 백엔드 · PRO 계정)

우리가 만드는 요청을 그대로 보내 합성까지 돌렸다.

| 확인한 것 | 결과 |
|---|---|
| `cellCutouts: [true,false,true,false]` 저장 | **그대로 응답에 돌아온다** |
| 그 누끼를 서버가 그리는가 | **안 그린다** — 아래 「누끼는 프론트가 굽는다」 |
| `STICKER source = S3 key` | 202 → **DONE**, 결과에 그려짐(`rgb(255,0,128)`) |
| `TEXT` + `renderedKey` | 202 → **DONE**, 글자 층이 그려짐 |
| **옛 형식**(`/stickers/x.png` + `renderedKey` 없는 TEXT) | 프레임 저장은 **200**, 그 프레임으로 합성은 **400 GEN-002** |
| `background.value` 를 `#` 없이 `"23262d"` 로 | **먹는다** — 결과 배경 `rgb(35,38,45)` |
| 슬롯 좌표 | `frameLayouts.ts` classic-4 와 정확히 일치, 캔버스 2000×6000 |

### 누끼는 프론트가 굽는다

서버와 합성 Lambda 는 `cellCutouts` 로 아무것도 그리지 않는다(2026-10-27 백엔드 코드로 확인). 이 값은 편집기가 저장한
프레임을 다시 열 때 어느 칸이 누끼인지 복원하는 데만 쓴다.

그래서 회원 업로드 경로가 켜진 칸의 원본을 올리기 **전에** 사람만 남기고 배경을 검정으로 바꾼다
(`lib/fourcutCompose.ts` 의 `bakePersonCutouts` → `lib/canvas/personCutout.ts`). 어느 칸이 켜졌는지는 합성에 쓰는
서버 프레임의 `cellCutouts` 에서 읽는다(`resolveComposeFrame`).

못 굽는 자리도 **던지지 않는다** — 누끼 하나 때문에 촬영 전체를 잃지 않는다.
모델을 못 받으면 그 칸만 원본으로 나가고, 프레임 조회가 흔들리면 전부 꺼진 것으로 보고 간다.

| 경로 | 누끼를 누가 굽나 |
|---|---|
| 회원(서버 합성) | **프론트가 업로드 전에** 원본 픽셀에 굽는다 |
| 비회원(브라우저 합성) | **아무도 안 굽는다** — 내려받는 그림에는 누끼가 없다 |
| 비회원 → 로그인 인계 | 보관한 원본을 회원 경로로 다시 올리므로 **그때 구워진다** |

비회원이 내려받는 그림과 로그인 뒤 기록에 남는 그림이 갈린다 — 뒤쪽에만 누끼가 있다.

**저장이 성공한다고 쓸 수 있는 프레임이 아니다.** 저장(200)과 합성(400)이 갈리는 것이
이 버그가 오래 안 보였던 이유다 — 사용자는 사진을 다 찍고 마지막 화면에서야 실패를 만났다.

### 응답의 `source` 와 `key` 는 다르다

`ComponentResponse.source` 는 **그릴 값**(PHOTO 는 presigned GET URL), `key` 는
**정규화된 순수 S3 key** 다. 스웨거가 못박아 뒀다 — *"수정 요청을 다시 만들 때 `source`
자리에 이 값을 넣는다."* 그래서 `toThemeExportJson` 은 `key` 를 `source` 로 되돌리고,
받은 URL 은 렌더 전용(`renderUrl`)으로 옮긴다. URL 을 그대로 저장하면 만료되는 주소가
프레임에 박히고 합성도 통과하지 못한다.

`renderedKey` 는 **응답에 실리지 않는다**(합성 전용). 그래서 저장된 TEXT 프레임을 다시
저장할 때는 글자 층을 **항상 새로 구워야** 한다 — 옛 key 를 재사용할 방법이 없고,
재사용하면 글자를 고쳤을 때 결과물만 조용히 어긋난다.

## 약관 동의 (2026-08-23 실측 — 로컬 백엔드에 관리자로 등록해 끝까지 확인)

| 엔드포인트 | 인증 | 비고 |
|---|---|---|
| `GET /api/terms` | **불필요** | 활성 약관 + **본문 전문**. 본문만 따로 받는 API 는 없다 |
| `POST /api/auth/terms/consents` | 필요 | 동의·철회 |
| `GET /api/auth/terms/consents/me` | 필요 | 활성 약관 **전체** 기준 |
| `POST /api/admin/terms` | 관리자 | 약관 + 버전1 생성 |
| `POST /api/admin/terms/{termsId}/versions` | 관리자 | 개정(코드 아님, **termsId** 다) |

**약관 목록은 서버 데이터다.** 관리자가 등록하기 전까지 `GET /api/terms` 는 **빈 배열**이고
`consents/me` 도 빈 배열이다(실측). 즉 프론트가 코드를 상수로 박으면 안 된다 —
없는 코드로 동의를 보내면 `TERMS-001` 이다. `code`·`title`·`required` 는 **한 번 정하면
고칠 수 없고**(수정 API 가 없다) 바꿀 수 있는 건 본문뿐이다.

### 함정 세 개 (전부 재현함)

| 하면 | 된다/안 된다 |
|---|---|
| 본문 최상위를 **배열**로 (`[{code, agreed}]`) | 200 |
| 객체로 감싸기 (`{items:[...]}`) | **400 GEN-006** |
| 필수 약관에 `agreed:false` | **400 TERMS-003** — 정책상 탈퇴로만 |
| 없는/비활성 코드 | **404 TERMS-001** |
| 선택 약관 동의 → 철회 | 200, `NOT_AGREED` 로 돌아가고 `agreedVersion` **키가 사라진다** |
| 동의한 적 없는 선택 약관에 `agreed:false` | 200 (무해) — 매번 전체를 보내도 된다 |

**전부 아니면 전무다.** 세 번째 항목에서 실패하면 앞의 두 개도 저장되지 않는다.
검증 실패는 `GEN-002` 하나로만 오고 **어느 항목이 왜 틀렸는지 알려주지 않는다**
(본문이 배열이라 필드 경로를 담는 `GEN-003` 형식을 못 쓴다) → 보내기 전에 프론트가 거른다.

### 개정 → 재동의

`POST /api/admin/terms/{id}/versions` 로 본문을 고치면 그 약관에 동의했던 사용자는
`NEEDS_RECONSENT` 가 된다(`agreedVersion` 은 옛 버전, `latestVersion` 은 새 버전).
재동의하면 `AGREED` + `agreedVersion = latestVersion`.

⚠️ **서버는 재동의를 강제하지 않는다.** 재동의하지 않아도 다른 API 는 전부 정상 동작한다.
언제 막을지는 프론트가 정한다 → 우리는 **보호 화면에서만** 막는다
(`components/terms/TermsConsentBridge.tsx`). 랜딩·약관 화면까지 막으면 무엇에 동의하는지
읽으러 갈 수조차 없다.

### 우리가 붙인 방식

동의 API 는 인증이 필요한데 우리 가입은 계정만 만들고 로그인시키지 않는다. 그래서
가입 화면이 고른 값을 `lib/pendingTermsConsent.ts` 에 하루짜리로 보관하고,
로그인 뒤 `TermsConsentBridge` 가 서버 장부에 기록한다. 소셜 로그인처럼 동의 화면을
거치지 않은 계정은 `NOT_AGREED` 로 잡혀 같은 재동의 화면이 받는다.

**동의 이력은 "법적 증빙용이라 수정·삭제되지 않는다."** 그래서 같은 동의를 두 번 보내면
장부에 두 줄이 남는다 — 브리지가 in-flight 가드를 두는 이유다.

### 운영 약관

운영에는 2026-11-29 에 셋을 등록했다(`tos`·`privacy` 필수, `marketing` 선택). 활성 약관이 비었거나 조회에 실패하면
가입 화면은 폼과 소셜 버튼을 열지 않고 재시도·로그인·비회원 체험을 안내한다. 가입 화면은 서버에서 받은 본문을
보여 주므로, 정적 법무 페이지(`packages/shared/src/legal.ts`)를 고치면 등록 본문도 같이 고친다.

## 스티커·글자 실측 (2026-08-20 재현)

| 프레임 구성 | compose |
|---|---|
| `STICKER source="/stickers/heart.png"` (정적 경로) | **400 GEN-002** |
| `TEXT` 에 `renderedKey` 없음 | **400 GEN-002** |
| `STICKER source=<S3 key>` | 202 → **DONE** |
| `TEXT` + `renderedKey` | 202 → **DONE** |

**자산은 공용이어도 된다.** 성공한 두 건은 스티커·글자층이 *관리자* S3 루트에 있고 합성은
*다른 일반 사용자*가 돌렸는데 통과했다. 본인 소유여야 하는 것은 `sourceKeys`(원본 4장)뿐이다.
→ 기본 스티커 세트를 서버가 한 번만 올려 두면 사용자마다 중복 업로드하지 않아도 된다.

---

# 고친 어긋남과 이유

가드를 걷으면 다시 깨지는 것들이라 남긴다. 번호는 코드 주석이 가리키므로 바꾸지 않는다(8 = D-4, 9 = D-5).

5. **비밀번호 변경 다이얼로그가 상한(20자)을 몰랐다** (2026-09-02). 서버
   `ChangePasswordRequest.newPassword` 는 `minLength 8 / maxLength 20` 인데 다이얼로그는
   하한만 셌다 — 21자가 그대로 나갔고, 돌아온 `GEN-003` 의 필드 사유가 Bean Validation
   기본 **영문**이라 `apiError` 의 `HANGUL_PATTERN` 이 버려서 화면에는
   「입력값을 다시 확인해 주세요.」만 떴다. 지금은 위아래를 둘 다 잡는다
   (`PasswordChangeDialog.tsx` 의 `validateNewPasswordLength`).

   ⚠️ **가입용 공용 `validatePassword()` 를 끌어오지 않았다.** 이 API 의 서버 규칙은
   `@NotBlank` + `@Size(8, 20)` 이 전부고 **`@Pattern` 이 없다** — 스웨거
   `ChangePasswordRequest` 에 `pattern` 키가 없고, 라이브로도 그렇다(아래 9 의 재현).
   공용 규칙을 쓰면 서버가 받아 주는 비밀번호를 화면이 막는다. 로그인 화면도 같은 이유로
   공용 규칙을 걷어냈다(아래 9) — 두 항목을 같이 읽어야 한다.

6. **글자를 지운 TEXT 가 프레임 저장 전체를 400 으로 만들었다** (2026-09-02).
   `ComponentRequest.source` 는 `minLength 1`(@NotBlank)이고 TEXT 의 `source` 는 글자 내용
   그 자체라, 빈 레이어 하나가 `components[0].source: must not be blank` 로 저장을 통째로
   죽였다. 지금은 `toCreateFrameRequest` 가 빈 source 컴포넌트를 요청에서 뺀다
   — 판정은 `lib/frameApi.ts` 의 `isBlankSourceComponent` 가 쥐고, 요청 필터와 프레임 내용 지문(위 8번)이 **같은 함수**를 쓴다.
   지우는 것 자체는 막지 않고 — 막으면 고쳐 쓰지도 못한다 — 사라진다는 사실을 속성 패널이
   미리 말한다(`InspectorPanel.tsx`).

7. **업로드 크기 가드가 상한에만 있었다** (2026-09-02). 서버 `fileSize` 는 1 이상이다
   (스웨거 설명 「1 ~ 10485760」. 스키마의 `minimum: 0` 은 설명과 어긋나 있고 **실제로는
   0을 거절한다** — `파일 크기는 0보다 커야 합니다.`). 지금은
   `lib/presignedUploadApi.ts` 가 위아래를 둘 다 막는다
   (`MIN_UPLOAD_BYTES`·`MAX_UPLOAD_BYTES`, 빈 파일 문구는 `EMPTY_UPLOAD_MESSAGE`).

8. **`generationKey` 가 프레임 내용 변경을 못 봤다 → 서버가 옛 결과를 재생했다**
   (D-4, 2026-09-02). `generationKey` 는 `remoteFrameId` 를 맨 숫자 그대로 담는데 프레임
   수정은 같은 id 로 가는 PUT 이라, 내용을 고쳐도 키가 안 변하고 서버는 같은 멱등키를 새로
   그리지 않는다. 재현:

   ```
   POST .../media/compose  {frameId:7, …, idempotencyKey:"K"}     → 202 {"jobId":1}
   PUT  /api/auth/user/frame/7   background #FFFFFF → #1ED760      → 200
   POST .../media/compose  {frameId:7, …, idempotencyKey:"K"}     → 202 {"jobId":1}  ← 수정 전 작업
   POST .../media/compose  {frameId:7, …, idempotencyKey:"K-new"} → 202 {"jobId":2}
   ```

   그때는 `FrameResponse` 에 `updatedAt`·`version` 이 없어 프론트가 읽어 온 내용에서 지문을
   만들었고, 지금도 그렇다(두 필드는 그 뒤에 들어왔다) — `lib/shootSessionStore.ts` 의
   `buildFrameContentKey`, 호출부는 `app/create/result/page.tsx` 가
   `ensureComposeIdempotencyKey(generationKey, themeData)` 로 지문을 넘긴다.
   지문을 `generationKey` 에 **직접 넣지 않은** 이유는 프레임 내용이 네트워크로 늦게
   도착하기 때문이다 — 모르는 동안 키가 흔들리면 진행 중인 합성이 버려지고 같은 네컷이
   두 벌 접수된다(8-24 에 실제로 남았다). 그래서 지문은 두 번째 인자로 따로 받고,
   「아직 못 읽음 → 키 유지 / 처음 읽음 → 지문만 각인 / 바뀜 → 새 키 + `imageResult: null`」
   세 갈래다. 지문에 `renderUrl`·`background.url` 은 **넣지 않는다**(조회마다 다시 서명돼서
   넣으면 매번 새 키가 나온다).

   지문만으로는 구멍이 하나 남았다 — **첫 테마 조회가 실패하면 지문이 null 로 남아**, 그 뒤
   프레임을 고쳐도 「처음 알게 됐을 때」로 보고 쓰던 키를 유지한다. 그래서 **편집기 저장
   시점에도 키를 버린다**: `components/theme/editor/ThemeEditorPage.tsx` 가 `updateFrame`
   200 뒤에 `useShootSession.getState().noteRemoteFrameEdited(remoteFrameId)` 를 부르고,
   그 프레임이 지금 촬영에 쓰는 프레임이면 `composeIdempotency` 와 `imageResult` 를 함께
   버린다. **저장은 조회와 달리 실패할 수 없는 사실**이라 지문을 못 읽었어도 쓸 수 있다.

   **버리는 조건은 출력 지문이다** — 저장 직전 `buildFrameContentKey(themeJson)` 를
   불러올 때 잡아 둔 지문과 비교한다. 이름·설명만 고치거나 아무것도 안 고치고 다시
   저장해도 `updateFrame` 은 200 이라, 조건 없이 버리면 결과 화면이 같은 그림을 새
   멱등키로 다시 접수해 **보관함에 두 벌**이 남는다(8-24 의 실패와 같다).

   판정에 편집기의 이탈 경고용 지문(`buildEditorSignature`)을 쓰면 안 된다. 그쪽은
   컴포넌트를 통째로 직렬화해서 `locked` 처럼 **그림에 안 나오는 값**까지 「고쳤다」로
   보므로, 레이어를 잠그기만 해도 같은 그림이 두 벌 접수된다. 「출력을 바꾸는 값」의
   소유자는 `buildFrameContentKey` 하나다(AGENTS.md 「규칙의 소유자」).

   비교 대상은 **실제로 서버에 보낸 `themeJson`** 이다. 사용자가 저장을 누른 시점의 편집기
   상태가 아니라 `finalizeAssetsForSave()` 까지 끝난 값이라, 누르고 나서 끝난 누끼 작업처럼
   대기 중에 바뀐 것도 판정에 들어간다.

   지문은 **저장 요청에서 빠지는 레이어도 뺀다.** 글자를 지운 TEXT 는
   `toCreateFrameRequest` 가 요청에서 빼므로(위 6번) 서버가 그리는 그림에 없다 — 지문이
   그걸 보면 서버에 가지도 않는 레이어를 옮기기만 해도 두 벌이 접수된다. 그 규칙의
   소유자는 `lib/frameApi.ts` 의 `isBlankSourceComponent` 이고, 요청 필터와 지문이
   **같은 함수**를 쓴다.

   회귀는 `ThemeEditorPage.test.tsx` 의 여섯 케이스가 지킨다 — 출력이 달라지면 버리고,
   그대로면 안 버리고, 편집기 상태만 바뀌면 안 버리고, 저장 대기 중에 끝난 변경도 잡고,
   빈 TEXT 만 늘어난 저장은 안 버리고, 다른 프레임이면 안 건드린다.

   ⚠️ **우리 편집기 밖에서 고친 경우는 여전히 못 본다** — 다른 기기·다른 세션에서 같은
   계정으로 프레임을 고치면 이쪽은 조회로만 알 수 있고, 그 조회가 실패하면 옛 키가 나간다.
   지금은 `FrameResponse.version` 이 오지만 이 판정에 쓰지 않는다. 조회가 실패하면 그 값도
   못 받으므로 `version` 을 써도 이 구멍은 그대로다.

9. **로그인 화면이 회원가입 규칙으로 로그인을 막았다** (D-5, 2026-09-02). 서버
   `LoginRequest.password` 는 `minLength 1` 뿐이다 — **상한도 문자 종류 제한도 없다.**
   그런데 `app/login/page.tsx` 가 가입용 `validatePassword`
   (`packages/shared/src/auth-validation.ts`)를 그대로 불러서, 그 규칙 밖 비밀번호는
   **요청이 나가지도 않았다.** 갓 만든 계정으로 끝까지 재현했다:

   ```
   PATCH /api/harucut/change/password  newPassword "abcd~1234"       → 200 GEN-000  (~ 는 정규식 밖)
   POST  /api/harucut/login            같은 비밀번호                    → 200 {"userStatus":"ACTIVE"}
   PATCH /api/harucut/change/password  newPassword "비밀번호12345678"    → 200 GEN-000  (한글도 받는다)
   PATCH /api/harucut/change/password  newPassword 21자                → 400 GEN-003 "size must be between 8 and 20"
   ```

   지금은 `app/login/page.tsx` 가 빈 값만 잡는다(`if (!password)`). 회귀는
   `app/login/page.test.tsx` 가 지킨다. 가입(`signup/page.tsx`)과
   재설정(`useForgotPasswordFlow.ts`)은 그대로 공용 규칙을 쓴다 — 그쪽은 *만들지 못하게*
   하는 것이라 이미 가진 비밀번호로 못 들어가는 것과 성격이 다르다.

5·6·7 은 **프론트만 고친 것이다.** 백엔드 제약은 셋 다 지금도 그대로라
(2026-09-02 `/v3/api-docs` 재확인) 가드를 걷으면 그날로 다시 400 이다.
8·9 는 방향이 반대다 — 서버가 **안 거는** 제한을 화면이 걸고 있었고(9), 서버가 같은 멱등키를 다시
그리지 않아 화면이 바뀐 것을 알아내야 했다(8).

---

# 모든 등급이 무제한이다

백엔드 `PlanTier` 는 BASIC·PLUS·PRO 모두 프레임 수와 보관 기간이 무제한이다(2026-12-30 백엔드 코드로 확인).
스웨거 설명의 「BASIC 0 / PLUS 3」·「3일 / 3개월」은 적용되지 않은 예정 값이다.

2026-11-29 에 첫 출시는 이대로 내고 화면에서 요금제를 숨기기로 했다 — 다시 열 때 할 일은
[release/launch-status.md](./release/launch-status.md) 「요금제를 다시 열 때」가 갖는다.

- 프레임 한도는 `resolveFrameCapacity` 가 정적 표보다 서버 `usage` 를 우선한다.
- 보관 **기간**은 API 에 값이 없다. `usage` 의 필드 다섯은 전부 프레임 개수다.

## 2026-10-18 운영 결과 형식·시각

- 실제 합성 파일은 JPEG(4000×6000), 이전 결과에는 PNG도 있을 수 있다. 결과 확장자를 PNG로 고정하지 않고 S3 원본 경로·다운로드 응답 MIME으로 결정한다.
- 결과 재진입은 동일 `mediaId`를 재생한다. 이름 PATCH는 조회와 분리하고, 게스트 인계의 최초 이름 지정만 서버 기본 이름인 경우 수행한다. 사용자가 바꾼 이름은 보존한다.
- 미디어의 `createdAt: 2026-10-18T23:24:59.641949`는 실제 KST 생성 시각과 같았다. `userMediaApi`에서 시간대 없는 미디어 시각만 `+09:00`으로 정규화한다. 명시된 `Z`/오프셋과 다른 API의 UTC 계약은 변경하지 않는다. 서버가 오프셋을 명시하면 이 보정 없이도 동일하게 동작한다.
- BASIC 사용량은 한도 `-1`, 무제한 `true`였고 커스텀 프레임 저장이 성공했다. 가격표는 현재 사용량 조회와 도입 예정 기준을 구분한다. 보관 기간은 사용량 응답에 없으므로 빈 기록을 기간 만료로 단정하지 않는다.

## 2026-11-02 출시 전 범위

경로·필드의 원본은 백엔드 develop 의 `docs/api/openapi.generated.json` 이다. 여기에는 거기서 읽히지 않는 약속만 적는다.

- **사유:** 운영자 링크 회수, 프레임 회수, 계정 정지·해제는 `reason` 필수(1~500자). 어기면 400 `GEN-003`. 참가자 본인의 링크 회수는 사유가 없다.
- **결과 링크 회수:** 작업의 링크를 전부 끊는다. 고를 수 없다(서버가 토큰 원문을 모른다). 응답은 `{ revokedCount }`. 끊긴 링크는 기존 401 `RESULT-001`.
- **프레임 회수:** `FrameVersionResponse` 에 `revokedAt`·`revokedReason` 이 붙는다. 회수되지 않았으면 키가 없다. 발행본 목록(`.../versions`)에는 회수본도 오고, 고르기 목록에서는 빠진다. 최신 발행본이 회수되면 프레임이 고르기 목록에서 빠지고 이전 발행본으로 내려가지 않는다. 공개 행사 `frames` 에 `isDefault` 항목이 없을 수 있어 `find(isDefault) ?? list[0]` 으로 읽는다.
- **계정 정지:** `GET /api/admin/users?email=` 은 배열이다(없으면 `[]`, 소셜 계정 때문에 같은 이메일이 여러 행일 수 있다). `userRole` 은 `ROLE_USER`·`ROLE_ADMIN` 이고 `provider` 는 이메일 가입이 `HARUCUT` 이다. 자기 자신과 마지막 ADMIN 은 403 `GEN-021` 이라 화면이 그 사정을 따로 말한다. 탈퇴 요청 중인 계정은 400 `AUTH-005` 다(정지로 덮으면 삭제 배치가 건너뛴다). 그래서 화면에 정지 버튼이 없다.
- **정지 계정:** 쓰지는 못하고 마이페이지에서 로그아웃과 탈퇴만 한다(2026-11-02 사용자 결정). 로그인·소셜·앱 코드 교환·재발급은 정상이고 토큰 `status` 가 `BLOCKED` 다. 열린 것은 `/api/auth/status`, `/api/auth/user/info`(`userStatus` 포함, 요청마다 DB 상태), 로그아웃, 재발급, 탈퇴, 복구다. 그 밖은 403 `AUTH-042`. 탈퇴를 복구하면 ACTIVE 가 아니라 다시 BLOCKED 다. 공간의 마지막 소유자는 탈퇴가 `MEMBER-004` 로 막히는데 정지 계정은 소유자를 넘길 수 없어 문의로 안내한다.
- **행사 고객의 사진 범위:** 초대받으면 언제 초대받았든 행사 사진을 모두 본다(2026-11-02 사용자 결정 — 결혼식이 끝난 뒤 신랑신부를 초대하는 일이 흔하다). 한때 있던 `includePast`·`photosFrom` 은 없앴다.
- **행사 고객 초대 목록:** 고객을 초대할 수 있는 사람(`INVITE_CUSTOMERS`)이 `GET /api/auth/events/{eventId}/invitations` 로 보고 `.../{invitationId}/revoke` 로 취소한다. 기한이 지났어도 취소하지 않은 초대는 `OPEN` 으로 온다 — 화면이 `expiresAt` 으로 「기한 지남」을 적는다. 토큰은 없다.
- **회차 하나에 결과 하나:** 같은 회차에 만드는 중이거나 완성된 합성이 있는데 새 멱등키로 접수하면 409 `PART-009`(`data: { jobId, status }`)다. 부스 세션은 `jobId` 로 결과 링크를 받을 수 없어(`PART-006`), 화면은 먼저 보낸 접수를 **같은 키로** 다시 물어 `resultToken` 을 받는다.
- **사진함 실패 코드:** `failure.code` 는 개인 합성의 `failureCode` 와 같은 값이다(이전 이름은 `INPUT_MISSING`·`TIMEOUT`·`COMPOSE_FAILED`).
- **디자이너:** `me/events` 행에서 `operations` 에 `EDIT_THEME` 이 있고 `MANAGE_EVENT` 가 없으면 꾸미기만 고치는 사람이다(`isThemeOnlyAccess`). OWNER·ADMIN 의 `operations` 는 `EDIT_THEME` 까지 넷이다. `PATCH` 는 `theme`·`frames` 만 받고 나머지는 403 `GEN-021`(`theme: null` 은 받는다). 게시는 `MANAGE_EVENT` 그대로다. 디자이너에게 200: 행사 조회, `effective-settings`, 공간 `frames`·`frame-versions`. 403: `usage`, `projects`, `brand-defaults` — 화면은 이 셋 없이 돈다.
- **게시 위반:** 회수된 발행본은 `field: frames[n]`, `reason: 긴급 회수된 발행본이다`.
- **문의처:** `copy.contact` 는 다른 문구처럼 200자 제한이고 공간·프로젝트 기본값에서 상속된다.
