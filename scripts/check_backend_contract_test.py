#!/usr/bin/env python3
"""check_backend_contract.py 가 **검사한 것만** 말하고, D 가 실제로 잡는지 본다.

왜 있나 — 이 스크립트는 한동안 필수 요청 필드를 **검사하지 않았다.** 그 한계가 독스트링·
--help·소스 주석·문서에만 적혀 있던 동안, 기본 실행 화면에는 "계약 일치 ✓" 한 줄만 남았다.
필수 필드를 빠뜨린 채로도 통과처럼 읽혔다. 그래서 원래 이 파일이 본 것은 **판정 화면에
한계가 같이 찍히는가** 하나였다.

지금은 D 가 진짜 검사다(FE 가 보내는 본문 ↔ 스웨거 required). 그래서 보는 것이 바뀌었다:
  1. 필수 필드가 빠지면 **실패**로 잡는가 — 검사기가 실패를 못 잡으면 없는 것과 같다.
  2. 다 보내면 통과하는가.
  3. 본문을 읽지 못한 경우를 **조용히 통과시키지 않고** 경고로 남기는가.
  4. 판정 문구가 검사 범위(A·B·C·D)를 정확히 말하는가.
  5. 한 경로를 여러 곳에서 부를 때 **호출부를 전부** 대조하는가 — 하나만 보면 순회 순서에
     따라 누락이 가려진다.
  6. 그 '전부' 를 **수집기가** 실제로 쌓는가 — 5 는 수집기를 목으로 갈아 끼우므로
     덮어쓰기가 되돌아와도 못 잡는다.
  7. 본문이 **최상위 배열**인 경로(`POST /api/auth/terms/consents`)도 검사에 드는가 —
     필수 필드가 `items` 의 항목 스키마에 있어서, 거기까지 안 따라가면 그 경로만
     통째로 빠진 채 "A·B·C·D 일치" 가 찍힌다.
  8. --base-url 이 로컬이 아니면 **로컬 jar 를 대지 않는가** — 컨테이너는 늘 이 기계의
     것이라, 운영 스펙에 대면 서로 다른 두 서버를 섞어 C 를 판정한다.
  9. 백엔드 develop 의 계약 산출물(--spec·--error-codes)을 주면 그 파일을 기준으로 삼는가 —
     운영 스펙을 받지 않고, C 의 서버 코드도 산출물 목록에서 가져오는가.
 10. 라우트 **수집기가** route 파일의 모양을 전부 읽는가 — 한 줄 팩토리(proxyRoute), 직접 쓴 함수,
     여러 메서드가 지역 헬퍼 하나를 나눠 쓰는 파일. 못 읽은 핸들러는 A·B·D 에서 조용히 빠진다
     (헬퍼형 23개가 그렇게 빠져 있었다).
 11. B 가 라우트의 **전체 경로**로 호출부를 찾는가 — 첫 `[` 앞까지만 보면 형제 라우트의 호출부가
     죽은 라우트를 가린다.
 12. 식별자로 넘긴 본문의 타입을 **그 호출부의** 선언에서 읽는가.

레포에 pytest 가 없고 scripts/ 에도 테스트 하네스가 없어서, 표준 라이브러리만 쓰고
직접 돌리는 형태로 둔다:

    python3 scripts/check_backend_contract_test.py

백엔드도 도커도 필요 없다 — 스펙·에러코드·라우트·본문 수집을 전부 가짜로 갈아 끼운다.
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
TARGET = os.path.join(HERE, "check_backend_contract.py")

_spec = importlib.util.spec_from_file_location("check_backend_contract", TARGET)
cbc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cbc)

# run() 이 cbc.collect_fe_payloads 를 목으로 갈아 끼우므로, 진짜 수집기를 여기서 붙잡아 둔다.
REAL_COLLECT_FE_PAYLOADS = cbc.collect_fe_payloads
REAL_COLLECT_FE_ROUTES = cbc.collect_fe_routes
REAL_HAS_CALLER = cbc.has_caller

COMPOSE = "/api/auth/user/media/compose"
FE_ROUTE = "/api/client/user/media/compose"
LOCAL = "http://localhost:8080"


def spec_with(required: list[str]) -> dict:
    return {
        "paths": {
            COMPOSE: {
                "post": {
                    "responses": {"200": {"description": "ok"}},
                    "requestBody": {
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/ComposeRequest"}
                            }
                        }
                    },
                }
            }
        },
        "components": {
            "schemas": {"ComposeRequest": {"type": "object", "required": required}}
        },
    }


def array_spec_with(required: list[str]) -> dict:
    """최상위가 **배열**인 요청 본문. `POST /api/auth/terms/consents` 가 이 모양이다.

    필수 필드가 `schema.required` 가 아니라 `items` 가 가리키는 항목 스키마에 있다.
    하네스의 경로 이름은 그대로 두고 **본문 모양만** 그 엔드포인트와 같게 만든다.
    """
    spec = spec_with([])
    spec["paths"][COMPOSE]["post"]["requestBody"]["content"]["application/json"]["schema"] = {
        "type": "array",
        "items": {"$ref": "#/components/schemas/ComposeRequest"},
    }
    spec["components"]["schemas"]["ComposeRequest"] = {"type": "object", "required": required}
    return spec


FAKE_SPEC = spec_with(["frameId", "sourceKeys"])


SITE = "apps/web/lib/composeApi.ts:42"


def run(
    argv: list[str],
    spec: dict = FAKE_SPEC,
    called: bool = True,
    payload: set[str] | None = frozenset({"frameId", "sourceKeys", "idempotencyKey"}),
    sites: list[tuple[str, set[str] | None]] | None = None,
    jar=lambda: {"GEN-001"},
) -> tuple[int, str]:
    """실제 main() 을 돌리되 백엔드·도커·파일 스캔은 전부 가짜로 채운다.

    payload=None 이면 "본문을 못 읽었다" 를 흉내 낸다.
    sites 를 주면 같은 경로를 여러 곳에서 부르는 상황을 그대로 넣는다.
    """
    call_sites = sites if sites is not None else [
        (SITE, set(payload) if payload is not None else None)
    ]
    cbc.problems.clear()
    cbc.warnings.clear()
    cbc.fetch_spec = lambda _base_url: spec
    cbc.collect_fe_routes = lambda: [("POST", COMPOSE, FE_ROUTE)]
    cbc.has_caller = lambda _route: called
    cbc.collect_fe_payloads = lambda: {("POST", FE_ROUTE): call_sites}
    # C 를 깨끗하게 통과시켜 A·B·C 가 전부 OK 인 상태를 만든다.
    cbc.jar_error_codes = jar
    cbc.fe_error_codes = lambda: {"GEN-001"} | cbc.CLIENT_ONLY_CODES

    # jar 를 쓸지가 --base-url 에 달렸다. HARUCUT_API 가 운영을 가리키는 셸에서도 같은 결과가
    # 나오게 로컬로 고정한다 — argparse 는 뒤에 온 값을 쓰므로 argv 로 덮을 수 있다.
    sys.argv = ["check_backend_contract.py", "--base-url", LOCAL, *argv]
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        code = cbc.main()
    return code, buf.getvalue()


def last_line(out: str) -> str:
    return [l for l in out.splitlines() if l.strip()][-1]


def test_missing_required_field_fails() -> None:
    """서버가 요구하는데 FE 가 안 보내면 **실패**다. 이 검사의 존재 이유다."""
    code, out = run([], spec=spec_with(["frameId", "sourceKeys", "layers"]))
    assert code == 1, out
    assert "빠진 필수 필드" in out and "layers" in out, out


def test_every_call_site_of_one_endpoint_is_checked() -> None:
    """같은 경로를 두 곳에서 부르면 **둘 다** 본다.

    본문을 경로마다 하나만 들고 있으면 나중에 순회한 것이 앞을 덮는다. 그러면 순서에 따라
    누락이 통째로 가려지거나(빠뜨린 쪽이 먼저) 멀쩡한 호출부가 대신 걸린다.
    그래서 두 순서 모두에서 빠뜨린 쪽만 이름이 찍혀야 한다.
    """
    ok = ("apps/web/lib/composeApi.ts:42", {"frameId", "sourceKeys"})
    missing = ("apps/web/app/shoot/result/page.tsx:310", {"frameId"})
    for order in ([ok, missing], [missing, ok]):
        code, out = run([], sites=list(order))
        assert code == 1, out
        assert "sourceKeys" in out, out
        assert missing[0] in out, out          # 어느 호출부인지 출력만 보고 안다
        assert ok[0] not in out, out           # 멀쩡한 쪽을 같이 걸지 않는다


def test_collector_keeps_every_call_site_of_one_endpoint() -> None:
    """수집기가 키마다 본문을 **전부** 쌓는가.

    바로 위 테스트는 `collect_fe_payloads` 를 목으로 갈아 끼우므로 소비자 쪽 루프만
    고정한다. 수집기가 `out[key] = ...` 로 덮어쓰기로 되돌아가도 그 테스트는 녹색이다.
    그래서 여기서는 진짜 수집기를 임시 트리에 돌린다 — 가려진 누락이 이 검사가 있는 이유다.
    """
    with tempfile.TemporaryDirectory() as tmp:
        lib = os.path.join(tmp, "apps", "web", "lib")
        os.makedirs(lib)
        # 같은 경로를 두 곳에서 부르고, 한쪽만 sourceKeys 를 뺀다.
        with open(os.path.join(lib, "a_full.ts"), "w", encoding="utf-8") as fh:
            fh.write('clientApi.post("%s", { frameId, sourceKeys });\n' % FE_ROUTE)
        with open(os.path.join(lib, "b_missing.ts"), "w", encoding="utf-8") as fh:
            fh.write('clientApi.post("%s", { frameId });\n' % FE_ROUTE)

        original_root = cbc.ROOT
        cbc.ROOT = tmp
        try:
            payloads = REAL_COLLECT_FE_PAYLOADS()
        finally:
            cbc.ROOT = original_root

    sites = payloads[("POST", FE_ROUTE)]
    assert len(sites) == 2, sites
    by_file = {site.split(":")[0]: keys for site, keys in sites}
    assert by_file["apps/web/lib/a_full.ts"] == {"frameId", "sourceKeys"}, by_file
    assert by_file["apps/web/lib/b_missing.ts"] == {"frameId"}, by_file
    # 줄 번호가 붙어야 출력만 보고 찾아갈 수 있다.
    assert all(site.endswith(":1") for site, _ in sites), sites


def test_array_body_item_required_field_is_checked() -> None:
    """최상위가 배열인 본문도 **항목**의 필수 필드로 검사한다.

    `schema.required` 만 보면 이런 경로는 필수 필드가 없는 것으로 읽혀 D 에서 통째로
    빠진다 — 항목 필드를 빠뜨려도 종료코드 0 에 "A·B·C·D 일치 ✓" 가 찍혔다.
    """
    code, out = run(
        [],
        spec=array_spec_with(["code", "agreed"]),
        sites=[(SITE, {"code", "...array"})],
    )
    assert code == 1, out
    assert "빠진 필수 필드" in out and "agreed" in out, out
    # 표식은 대조용이지 FE 가 보내는 필드가 아니다. 출력에 새어 나오면 안 된다.
    assert "...array" not in out, out


def test_array_body_with_all_item_fields_passes() -> None:
    """항목 필드를 다 보내면 통과한다 — 배열이라고 무조건 걸리는 검사가 아니다."""
    code, out = run(
        [],
        spec=array_spec_with(["code", "agreed"]),
        sites=[(SITE, {"code", "agreed", "...array"})],
    )
    assert code == 0, out
    assert "빠진 필수 필드 없음" in out, out


def test_array_schema_against_object_body_is_not_silently_passed() -> None:
    """스웨거는 배열인데 FE 에서 읽은 본문이 객체면 **비교 자체가 틀린다.**

    항목 필수 필드를 배열의 최상위 키와 맞대는 대신 사람에게 넘긴다. 통과도 실패도 아니다.
    """
    code, out = run(
        [],
        spec=array_spec_with(["code", "agreed"]),
        sites=[(SITE, {"code", "agreed"})],
    )
    assert code == 0, out
    assert "본문 모양이 다르다" in out, out
    assert "경고" in out, out


def test_collector_reads_item_keys_of_an_array_body() -> None:
    """수집기가 배열 본문의 **항목** 키를 읽는가.

    위 세 개는 `collect_fe_payloads` 를 목으로 갈아 끼우므로 소비자 쪽만 고정한다.
    실제 `submitTermsConsents` 는 `TermsAgreementItem[]` 를 걸러 만든 변수를 넘긴다 —
    수집기가 거기까지 못 따라가면 소비자가 아무리 옳아도 "타입을 따라가지 못함" 만 남는다.
    """
    route = "/api/client/auth/terms/consents"
    with tempfile.TemporaryDirectory() as tmp:
        lib = os.path.join(tmp, "apps", "web", "lib")
        os.makedirs(lib)
        with open(os.path.join(lib, "termsApi.ts"), "w", encoding="utf-8") as fh:
            fh.write(
                "export type TermsAgreementItem = {\n"
                "  code: string;\n"
                "  agreed: boolean;\n"
                "};\n"
                "\n"
                "export async function submitTermsConsents(\n"
                "  items: TermsAgreementItem[],\n"
                "): Promise<void> {\n"
                "  const payload = items.filter((item) => item.code.length > 0);\n"
                '  await clientApi.post("%s", payload);\n'
                "}\n" % route
            )

        original_root = cbc.ROOT
        cbc.ROOT = tmp
        try:
            payloads = REAL_COLLECT_FE_PAYLOADS()
        finally:
            cbc.ROOT = original_root

    sites = payloads[("POST", route)]
    assert len(sites) == 1, sites
    _site, keys = sites[0]
    assert keys == {"code", "agreed", "...array"}, keys


def test_all_fields_present_passes() -> None:
    """다 보내면 통과한다 — 아무거나 실패시키는 검사가 아니다."""
    code, out = run([])
    assert code == 0, out
    assert "빠진 필수 필드 없음" in out, out


def test_unreadable_body_is_not_silently_passed() -> None:
    """본문을 못 읽으면 조용히 통과시키지 않고 경고로 남긴다."""
    code, out = run([], payload=None)
    assert code == 0, out
    assert "본문의 타입을 따라가지 못함" in out, out
    assert "경고" in out, out


def test_verdict_names_what_it_checked() -> None:
    """맨 마지막 줄이 사람이 읽는 판정이다. 검사 범위를 정확히 말해야 한다."""
    _code, out = run([])
    tail = last_line(out)
    assert tail != "계약 일치 ✓", tail
    assert tail.startswith("A·B·C·D 일치 ✓"), tail


def test_warning_verdict_is_scoped_too() -> None:
    """경고만 있는 경로(아무도 안 부르는 프록시)도 같은 범위 표시를 단다."""
    code, out = run([], called=False)
    tail = last_line(out)
    assert code == 0, out
    assert tail.startswith("A·B·C·D 치명적 불일치 없음 ✓"), tail


def test_show_required_still_prints_the_list() -> None:
    """참고 목록 자체는 그대로 나온다 — 검사로 바꿨다고 목록을 없앤 게 아니다."""
    _code, out = run(["--show-required"], spec=spec_with(["frameId", "sourceKeys"]))
    assert "frameId" in out and "sourceKeys" in out, out


def test_missing_backend_path_still_fails() -> None:
    """D 를 붙였다고 A 실패 판정이 무뎌지지 않는다."""
    code, out = run([], spec={"paths": {}, "components": {"schemas": {}}})
    assert code == 1, out
    assert "가 백엔드에 없다" in out, out


def test_remote_base_url_never_reads_local_jar() -> None:
    """운영을 대조할 때 로컬 컨테이너의 jar 를 대지 않는다.

    예전에는 --base-url 과 무관하게 늘 로컬 jar 를 읽었다. 운영 스펙 ↔ 로컬 jar 로 섞이면
    로컬에만 맞춘 FE 표가 운영 기준 누락을 가린다. 여기서 jar 는 GEN-001 을 줘서 통과시키려
    들지만, 운영 스웨거가 적은 AUTH-012 가 FE 표에 없으니 누락으로 걸려야 한다.
    """
    def jar_must_not_run():
        raise AssertionError("로컬이 아닌데 jar 를 읽었다")

    spec = spec_with(["frameId", "sourceKeys"])
    spec["paths"][COMPOSE]["post"]["responses"]["401"] = {"description": "만료 `AUTH-012`"}
    code, out = run(["--base-url", "https://api.harucut.com"], spec=spec, jar=jar_must_not_run)
    assert code == 1, out
    assert "누락 AUTH-012" in out, out
    assert "로컬이 아니라 jar 를 안 읽고 스웨거 기준으로 대조했다" in out, out


def test_loopback_base_url_still_reads_jar() -> None:
    """127.0.0.1 도 로컬이다 — 지금처럼 jar 기준으로 대조한다."""
    calls: list[int] = []

    def jar():
        calls.append(1)
        return {"GEN-001"}

    code, out = run(["--base-url", "http://127.0.0.1:8080"], jar=jar)
    assert calls, out
    assert code == 0, out
    assert "기준: 실행 중인 jar 의 ErrorCode enum" in out, out


def test_artifacts_are_the_baseline_when_given() -> None:
    """--spec·--error-codes 를 주면 그 파일이 기준이다. --base-url 스펙도 jar 도 쓰지 않는다.

    --base-url 쪽 스펙(가짜)은 비워 둔다. 그걸 읽었다면 A 가 「백엔드에 없다」로 떨어진다.
    """
    def jar_must_not_run():
        raise AssertionError("산출물을 줬는데 jar 를 읽었다")

    with tempfile.TemporaryDirectory() as tmp:
        spec_path = os.path.join(tmp, "openapi.generated.json")
        codes_path = os.path.join(tmp, "error-codes.generated.json")
        with open(spec_path, "w", encoding="utf-8") as f:
            json.dump(spec_with(["frameId", "sourceKeys"]), f)
        with open(codes_path, "w", encoding="utf-8") as f:
            json.dump(
                [
                    {"code": "GEN-001", "status": 400, "message": "x"},
                    {"code": "MEDIA-001", "status": 409, "message": "y"},
                ],
                f,
            )
        code, out = run(
            ["--spec", spec_path, "--error-codes", codes_path],
            spec={"paths": {}, "components": {"schemas": {}}},
            jar=jar_must_not_run,
        )
    assert "가 백엔드에 없다" not in out, out
    assert "기준: 백엔드 계약 산출물의 ErrorCode 전체" in out, out
    # FE 표에는 GEN-001 만 있으니 산출물의 MEDIA-001 이 누락으로 걸려야 한다.
    assert code == 1, out
    assert "누락 MEDIA-001" in out, out


def _write(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


def _in_tree(files: dict[str, str], fn):
    """임시 저장소 트리에 파일을 놓고 진짜 수집기를 돌린다."""
    with tempfile.TemporaryDirectory() as tmp:
        for rel, text in files.items():
            _write(os.path.join(tmp, *rel.split("/")), text)
        original = (cbc.ROOT, cbc.API_DIR)
        cbc.ROOT, cbc.API_DIR = tmp, os.path.join(tmp, "apps", "web", "app", "api")
        cbc._caller_sources = None
        cbc.problems.clear()
        cbc.warnings.clear()
        try:
            return fn()
        finally:
            cbc.ROOT, cbc.API_DIR = original
            cbc._caller_sources = None


API = "apps/web/app/api/client"


def test_route_collector_reads_every_handler_shape() -> None:
    """수집기가 세 모양을 전부 읽는가 — 팩토리, 직접 쓴 함수, 지역 헬퍼를 나눠 쓰는 함수."""
    files = {
        # 한 줄 팩토리. prettier 가 인자를 줄마다 내려도 읽어야 한다.
        API + "/events/[eventId]/exports/route.ts": (
            'import { proxyRoute } from "@/app/api/client/_proxy";\n'
            'export const GET = proxyRoute("GET", "/api/auth/events/[eventId]/exports");\n'
            "export const POST = proxyRoute(\n"
            '  "POST",\n'
            '  "/api/auth/events/[eventId]/exports",\n'
            '  { forwardBody: false },\n'
            ");\n"
        ),
        # 직접 쓴 함수. 쿼리는 템플릿 밖에서 붙인다.
        API + "/admin/audit-logs/route.ts": (
            "export async function GET(req: Request) {\n"
            "  return proxyJson(req, { method: \"GET\", url: `${BASE_URL}/api/admin/audit-logs` + suffix });\n"
            "}\n"
        ),
        # 지역 헬퍼 하나를 두 메서드가 나눠 쓴다 — 주소는 export 보다 **앞**에 있다.
        API + "/user/frame-drafts/[draftId]/route.ts": (
            "async function forward(req, context, method) {\n"
            "  return proxyJson(req, { method, url: `${BASE_URL}/api/auth/user/frame-drafts/${encodeURIComponent(draftId)}` });\n"
            "}\n"
            "export async function GET(req, context) { return forward(req, context, \"GET\"); }\n"
            "export async function PUT(req, context) { return forward(req, context, \"PUT\"); }\n"
        ),
    }
    routes = _in_tree(files, REAL_COLLECT_FE_ROUTES)
    assert routes == [
        ("GET", "/api/admin/audit-logs", "/api/client/admin/audit-logs"),
        ("GET", "/api/auth/events/{}/exports", "/api/client/events/[eventId]/exports"),
        ("POST", "/api/auth/events/{}/exports", "/api/client/events/[eventId]/exports"),
        ("GET", "/api/auth/user/frame-drafts/{}", "/api/client/user/frame-drafts/[draftId]"),
        ("PUT", "/api/auth/user/frame-drafts/{}", "/api/client/user/frame-drafts/[draftId]"),
    ], routes


def test_route_collector_does_not_drop_a_handler_silently() -> None:
    """주소를 못 읽은 핸들러는 경고로, 내보낸 이름과 보내는 메서드가 다르면 실패로 남긴다."""
    cbc.problems.clear()
    cbc.warnings.clear()
    try:
        found = cbc.routes_in_source(
            "export async function GET(req) { return somethingElse(req); }\n"
            'export const POST = proxyRoute("DELETE", "/api/auth/x");\n',
            "/api/client/x",
        )
        assert found == [("POST", "/api/auth/x", "/api/client/x")], found
        assert any("GET /api/client/x 의 백엔드 경로를 읽지 못했다" in w for w in cbc.warnings), cbc.warnings
        assert any("POST 로 내보낸 핸들러가 백엔드에는 DELETE 로" in p for p in cbc.problems), cbc.problems
    finally:
        cbc.problems.clear()
        cbc.warnings.clear()


def test_dead_route_is_not_hidden_by_a_sibling_call() -> None:
    """B 는 전체 경로로 찾는다. 하위 경로(`…/${id}/download`)의 호출부가 `…/[id]` 를 살리지 않는다."""
    files = {
        "apps/web/lib/api.ts": (
            "clientApi.post(`/api/client/jobs/${jobId}/download`);\n"
            "clientApi.get(`/api/client/items/${encodeURIComponent(id)}`);\n"
            "clientApi.get(`/api/client/list?${query}`);\n"
            "clientApi.get(`/api/client/media${suffix}`);\n"
        ),
        # 프록시 route 자신은 호출부가 아니다.
        API + "/jobs/[jobId]/route.ts": "// /api/client/jobs/${jobId}\n",
    }

    def check():
        return {
            route: REAL_HAS_CALLER(route)
            for route in (
                "/api/client/jobs/[jobId]",
                "/api/client/jobs/[jobId]/download",
                "/api/client/items/[itemId]",
                "/api/client/items",
                "/api/client/list",
                "/api/client/media",
            )
        }

    assert _in_tree(files, check) == {
        "/api/client/jobs/[jobId]": False,
        "/api/client/jobs/[jobId]/download": True,
        "/api/client/items/[itemId]": True,
        "/api/client/items": False,
        "/api/client/list": True,
        "/api/client/media": True,
    }


def test_assembled_call_paths_count_as_callers() -> None:
    """앞부분을 헬퍼가 만들거나 마지막 조각이 글자 유니온인 호출부도 호출부다."""
    files = {
        "apps/web/lib/studio.ts": (
            'export type EventAction = "publish" | "close-capture";\n'
            "const ws = (id: string) => `/api/client/workspaces/${encodeURIComponent(id)}`;\n"
            "function exportBase(scope: Scope) {\n"
            "  return scope.projectId\n"
            "    ? `/api/client/projects/${scope.projectId}/exports`\n"
            "    : `/api/client/workspaces/${scope.workspaceId}/exports`;\n"
            "}\n"
            "export function listMembers(id: string) {\n"
            "  return clientApi.get(`${ws(id)}/members`);\n"
            "}\n"
            "export function download(scope: Scope, exportId: string) {\n"
            "  return clientApi.post(`${exportBase(scope)}/${exportId}/download`);\n"
            "}\n"
            "export function run(id: string, action: EventAction) {\n"
            "  return clientApi.post(`/api/client/events/${id}/${action}`);\n"
            "}\n"
        ),
    }
    routes = (
        "/api/client/workspaces/[workspaceId]/members",
        "/api/client/projects/[projectId]/exports/[exportId]/download",
        "/api/client/workspaces/[workspaceId]/exports/[exportId]/download",
        "/api/client/events/[eventId]/close-capture",
        # 헬퍼가 만들지 않는 조합은 살리지 않는다.
        "/api/client/workspaces/[workspaceId]/invitations",
        "/api/client/events/[eventId]/pause",
    )
    got = _in_tree(files, lambda: [REAL_HAS_CALLER(route) for route in routes])
    assert got == [True, True, True, True, False, False], got


def test_identifier_body_is_read_from_its_own_function() -> None:
    """같은 이름(`body`)의 파라미터를 여러 함수가 다른 타입으로 받아도, 그 호출부의 것을 읽는다."""
    files = {
        "apps/web/lib/drafts.ts": (
            "export function create(body: { document: unknown; assetIds: string[] }) {\n"
            '  return clientApi.post("/api/client/drafts", body);\n'
            "}\n"
            "export function update(id: string, body: { revision: number; document: unknown }) {\n"
            "  return clientApi.put(`/api/client/drafts/${id}`, body);\n"
            "}\n"
        ),
    }
    payloads = _in_tree(files, REAL_COLLECT_FE_PAYLOADS)
    assert payloads[("POST", "/api/client/drafts")][0][1] == {"document", "assetIds"}, payloads
    assert payloads[("PUT", "/api/client/drafts/{}")][0][1] == {"revision", "document"}, payloads


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
    print(f"{len(tests)}개 통과")
