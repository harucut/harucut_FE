/**
 * 기록 화면이 실패를 어떻게 말하는가.
 *
 * 다운로드·공유·삭제 실패는 `alert()` 였다. 브라우저 모달은 이 디자인의 것이 아닌 데다
 * 확인을 누르기 전까지 방금 바뀐 화면을 가려서, 마이페이지가 같은 이유로 걷어냈다
 * (app/mypage/page.tsx). 지금은 화면 맨 위 배너가 성공과 실패를 함께 맡는다.
 *
 * 못 박는 것은 두 가지다.
 *  - alert 를 걷어내면서 **실패까지 같이 걷어내지 않았는가.** 실패는 화면 안 문구로 남아야
 *    하고, 삭제 확인 창은 닫혀서 그 문구를 가리지 않아야 한다.
 *  - 목록이 길어도 그 자리에 붙어 있는가. 배너는 목록보다 위에 있어서, 아래쪽 카드에서
 *    누른 결과가 화면 밖에 그려지곤 했다.
 *  - 실패가 성공처럼 2.4초 만에 지워지지는 않는가. 성공은 결과가 화면에 이미 보이지만,
 *    실패는 읽을 시간이 필요하고 대개 다시 시도해야 한다.
 *
 * 공유는 2026-11-16 부터 공유 창(components/share/PhotoShareSheet.tsx)이 맡는다. 복사가 막힌 것과 링크를 못 만든 것을
 * 가르는 일도 그 창 안에서 한다 — 여기서는 창이 뜨고 무엇을 넘기는지만 본다.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import HistoryPage from "@/app/history/page";
import { sentenceText } from "@/tests/sentenceText";

const mockListMyMedia = jest.fn();
const mockListMyMediaOfMonth = jest.fn();
const mockGetMyUserInfo = jest.fn();
const mockDeleteMedia = jest.fn();
const mockGetMediaDownloadUrl = jest.fn();
const mockGetImageUrlByKey = jest.fn();
const mockSharePhoto = jest.fn();
const mockCreateMediaShareLink = jest.fn();

jest.mock("next/navigation", () => ({
  usePathname: () => "/history",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
}));

jest.mock("@/lib/userMediaApi", () => ({
  // 화면은 페이지로 받는다. 기존 시험은 한 페이지에 다 들어오는 목록으로 본다.
  listMyMediaOfMonth: (...args: unknown[]) => mockListMyMediaOfMonth(...args),
  listMyMediaPage: async (...args: unknown[]) => {
    const result = (await mockListMyMedia(...args)) as unknown[] | { items: unknown[]; total: number };
    return Array.isArray(result) ? { items: result, total: result.length } : result;
  },
  deleteMedia: (...args: unknown[]) => mockDeleteMedia(...args),
  getMediaDownloadUrl: (...args: unknown[]) => mockGetMediaDownloadUrl(...args),
  updateMediaDisplayName: jest.fn(),
  createMediaShareLink: (...args: unknown[]) => mockCreateMediaShareLink(...args),
}));

jest.mock("@/lib/userApi", () => ({
  getMyUserInfo: () => mockGetMyUserInfo(),
}));

jest.mock("@/lib/presignedUploadApi", () => ({
  getImageUrlByKey: (...args: unknown[]) => mockGetImageUrlByKey(...args),
}));

// 사진 파일 공유만 목으로 갈아 끼운다. 공유 창 안의 갈래는 components/share/PhotoShareSheet.test.tsx 가 본다.
jest.mock("@/lib/share", () => ({
  ...jest.requireActual("@/lib/share"),
  sharePhoto: (...args: unknown[]) => mockSharePhoto(...args),
}));

// 화면 껍데기는 이 테스트가 보는 것과 무관하고, 각자 라우팅·세션을 따로 건드린다.
jest.mock("@/components/layout/AppNav", () => ({ AppNav: () => null }));
jest.mock("@/components/layout/MobileTabBar", () => ({
  MobileTabBar: () => null,
}));

const ITEM = {
  mediaId: 7,
  s3Key: "media/7.png",
  displayName: "바다에서",
  createdAt: "2026-08-14T18:00:00",
};
/**
 * 목록 카드 버튼의 이름 — 카드 글자(이름 + 날짜)가 그대로 이름이다.
 * 날짜가 15일인 것은 오프셋 없는 값을 UTC 로 읽고(userMediaApi 의 KST 정규화는 여기서 목으로
 * 빠진다) 테스트가 서울 시간대에서 돌기 때문이다(jest.config.mjs) — 8월 15일 03시.
 */
const CARD = "바다에서 08.15";
/** 지우기 확인 창의 이름(ConfirmDialog 의 제목). 보기 화면도 dialog 라 이름으로 가른다. */
const CONFIRM_TITLE = "이 사진을 지울까요?";

/** 배너 자동 소멸 시간(page.tsx)보다 넉넉히 넘긴다. */
const PAST_AUTO_DISMISS_MS = 4000;

/** 삭제 종료 상한(lib/userMediaApi.ts 의 DELETE_DEADLINE_MS = 30초)보다 넉넉히 넘긴다. */
const PAST_DELETE_DEADLINE_MS = 31_000;
/*
  상한에 **닿기 직전**. 제품 상한(lib/userMediaApi.ts 의 DELETE_DEADLINE_MS = 30초)보다
  조금 작은 값이라, 상한을 줄이는 회귀가 나면 이 자리에서 먼저 끊긴다. 두 숫자가 갈라지면
  이 파일이 아니라 그쪽을 고친 사람이 여기도 봐야 한다 — 그래서 값이 아니라 관계를 적어 둔다.
*/
const JUST_BEFORE_DELETE_DEADLINE_MS = 29_000;

/** 멈춘 삭제가 상한에 걸렸을 때의 문구(page.tsx). */
const DELETE_STALLED_TEXT =
  "응답이 없어 삭제 결과를 확인하지 못했어요. 잠시 후 목록을 새로고침해 확인해 주세요.";

/**
 * 목이 아니라 **진짜** `deleteMedia`. 상한은 그 안에 있으니, 목으로 덮으면 이 파일이
 * 자기 목에 심은 타이머만 확인하게 된다. 전송은 `global.fetch` 를 갈아 끼워 흉내 낸다.
 */
const { deleteMedia: realDeleteMedia } = jest.requireActual<
  typeof import("@/lib/userMediaApi")
>("@/lib/userMediaApi");

/**
 * 응답도 실패도 오지 않는 fetch. 회선이 응답 없이 멈춘 상태다 — 끊길 때만 브라우저처럼
 * AbortError 로 깨진다(clientApi 의 isAbortError 가 name 으로 보는 그 오류).
 */
function stalledFetch() {
  return jest.fn(
    (_input: unknown, init?: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        });
      }),
  ) as unknown as typeof fetch;
}

/**
 * 곧바로 빈 204 를 주는 fetch. `Response` 전부가 필요하지 않다 — clientApi 가 읽는
 * 네 가지(status·ok·text·headers)만 흉내 낸다.
 */
function okFetch() {
  return jest.fn(async () => ({
    ok: true,
    status: 204,
    headers: undefined,
    text: async () => "",
  })) as unknown as typeof fetch;
}

/** 목록이 그려질 때까지 기다린다. 조회는 타이머가 아니라 프라미스로 끝난다. */
async function renderHistory() {
  render(<HistoryPage />);
  await act(async () => {});
  return screen.getByRole("button", { name: CARD });
}

/** 카드를 눌러 크게 본다. 저장·공유·지우기는 이 화면에만 있다. */
async function openViewer() {
  fireEvent.click(await renderHistory());
  return screen.getByRole("dialog", { name: "바다에서" });
}

/** 보기 화면 → ⋯ → 지우기 → 확인 창이 뜬 데까지. */
async function askDelete() {
  const viewer = await openViewer();
  fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
  fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
  return screen.getByRole("dialog", { name: CONFIRM_TITLE });
}

/**
 * 기록이 하나도 없는 상태로 그린다 — 보관 기간 안내는 이 자리에서만 나온다.
 *
 * 등급 조회는 목록 조회가 끝난 뒤에 이어서 돈다. 프라미스를 한 번만 흘려보내면 등급이
 * 아직 null 이라 어떤 등급을 넣어도 안내가 안 뜬 것처럼 보인다.
 */
async function renderEmptyHistory() {
  mockListMyMedia.mockResolvedValue([]);
  render(<HistoryPage />);
  await act(async () => {});
  await act(async () => {});
  return screen.getByText("저장한 기록이 아직 없어요.");
}

/** 확인 창의 "지우기" 까지. */
async function confirmDelete() {
  const confirm = await askDelete();

  await act(async () => {
    fireEvent.click(within(confirm).getByRole("button", { name: "지우기" }));
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  // 크게 보는 사진은 주소(?photo=)에 남는다. 앞 테스트의 주소로 시작하지 않게 되돌린다.
  window.history.replaceState(null, "", "/history");
  mockListMyMedia.mockResolvedValue([ITEM]);
  // 달력의 한 달 조회 — 기본은 같은 목록에서 그 달 것만 고른다.
  mockListMyMediaOfMonth.mockImplementation(async (month: string) => {
    const result = (await mockListMyMedia(0, 1000)) as Array<{ createdAt: string }> | { items: Array<{ createdAt: string }> };
    const list = Array.isArray(result) ? result : result.items;
    return list.filter((item) => item.createdAt.startsWith(month));
  });
  mockGetMyUserInfo.mockResolvedValue({ planTier: "BASIC" });
  mockGetImageUrlByKey.mockResolvedValue("https://cdn.example.com/media/7.png");
  mockGetMediaDownloadUrl.mockResolvedValue(
    "https://cdn.example.com/media/7.png?download=1",
  );
  mockSharePhoto.mockResolvedValue("shared");
  mockCreateMediaShareLink.mockResolvedValue("tok_0123456789abcdef");
  // 실패 경로는 console.error 로 원인을 남긴다. 테스트 출력까지 더럽힐 이유는 없다.
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("기록 화면의 실패 알림", () => {
  it("삭제에 실패하면 확인 창을 닫고 사유를 보던 사진 화면에 남긴다", async () => {
    mockDeleteMedia.mockRejectedValue(new Error("boom"));

    await confirmDelete();

    // 확인 창이 남아 있으면 문구를 가린다.
    expect(
      screen.queryByRole("dialog", { name: CONFIRM_TITLE }),
    ).not.toBeInTheDocument();
    // 목록 위 띠는 보기 화면에 가려 보이지 않는다 — 사유는 보기 화면 안에서 말한다.
    const viewer = screen.getByRole("dialog", { name: "바다에서" });
    expect(within(viewer).getByText("사진을 지우지 못했어요.")).toBeInTheDocument();
    // 지우지 못했으니 목록에도 그대로 있어야 한다.
    expect(screen.getByRole("button", { name: CARD })).toBeInTheDocument();
  });

  it("실패 문구는 시간이 지나도 지워지지 않는다", async () => {
    mockDeleteMedia.mockRejectedValue(new Error("boom"));

    await confirmDelete();

    await act(async () => {
      jest.advanceTimersByTime(PAST_AUTO_DISMISS_MS);
    });

    expect(screen.getByText("사진을 지우지 못했어요.")).toBeInTheDocument();
  });

  /*
    jsdom 은 배치를 계산하지 않으니 "뷰포트 안인가"는 여기서 못 본다. 걸 수 있는 최대치는
    배너를 감싼 띠가 붙어 있는 상자인가 하나다 — 그 클래스가 사라지면 결과가 다시 화면
    밖으로 나간다(390×844 실측으로 맨 아래 카드 삭제 실패 시 배너 top 이 -3,917px 이었다).
    지금 목록 위 띠에 오는 결과는 지운 뒤의 것이다 — 지운 사진의 보기 화면은 닫힌다.
  */
  it("지우면 보기 화면을 닫고 결과를 목록 위 띠에 붙여 말한다", async () => {
    mockDeleteMedia.mockResolvedValue(undefined);
    await confirmDelete();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const banner = screen.getByText("사진을 지웠어요.");
    expect(banner.parentElement).toHaveClass("sticky");
  });

  /*
    ── 회귀: 응답 없이 멈춘 삭제에서 빠져나올 수 있는가 ──

    확인 창은 실행 중에는 취소·배경·Escape 를 전부 막는다 — 되돌릴 수 없는 DELETE 가 도는
    사이 닫히면 결과와 실패 사유를 볼 자리가 사라져서다(components/ui/ConfirmDialog.tsx).
    그 가드는 `running` 이 **언젠가 내려온다**는 것을 전제로 한다.

    예전에는 `deleteMedia` 에 종료 상한이 없었다. fetch 는 스스로 끝나지 않으니 회선이
    응답 없이 멈추면(모바일에서 흔하다) 프라미스가 영영 안 끝나고 `running` 도 안 내려온다.
    가드가 영구화되면서 포커스는 아무 동작도 하지 않는 취소 버튼에 갇히고, 사용자는
    새로고침 전까지 앱을 쓸 수 없었다.

    여기서는 목이 아니라 진짜 `deleteMedia` 를 태운다 — 상한은 그 안에 있다.
  */
  describe("응답 없이 멈춘 삭제", () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it("상한이 지나면 확인 창이 닫히고 결과를 모른다고 말한다", async () => {
      global.fetch = stalledFetch();
      mockDeleteMedia.mockImplementation(realDeleteMedia);

      await confirmDelete();

      // 상한 전에는 그대로 막혀 있어야 한다 — 여기까지는 예전 판단 그대로다.
      expect(screen.getByRole("dialog", { name: CONFIRM_TITLE })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.getByRole("dialog", { name: CONFIRM_TITLE })).toBeInTheDocument();
      // Escape 는 맨 위 창(확인 창) 것이다. 아래 깔린 보기 화면이 대신 닫히지도 않는다.
      expect(screen.getByRole("dialog", { name: "바다에서" })).toBeInTheDocument();

      await act(async () => {
        jest.advanceTimersByTime(PAST_DELETE_DEADLINE_MS);
      });
      await act(async () => {});

      expect(
        screen.queryByRole("dialog", { name: CONFIRM_TITLE }),
      ).not.toBeInTheDocument();
      expect(screen.getByText(sentenceText(DELETE_STALLED_TEXT))).toBeInTheDocument();

      /*
        문구가 "지우지 못했어요"가 아닌 이유, 목록에서 빼지 않는 이유는 같다 —
        끊긴 쪽에서는 요청이 서버까지 갔는지 알 수 없다. 지워졌는데 남아 있다고 하거나
        안 지워졌는데 지웠다고 하거나, 어느 쪽이든 화면이 거짓말을 하게 된다.
      */
      expect(screen.getByRole("button", { name: CARD })).toBeInTheDocument();
    });

    /*
      반대쪽 못. 상한을 너무 짧게 잡거나 아예 "삭제는 늘 실패로 끝낸다"로 바꿔도 위
      케이스는 통과한다. 제때 답이 오는 평범한 삭제는 상한에 걸리지 않아야 한다.
    */
    it("제때 끝나는 삭제는 상한에 걸리지 않는다", async () => {
      global.fetch = okFetch();
      mockDeleteMedia.mockImplementation(realDeleteMedia);

      await confirmDelete();

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByText("사진을 지웠어요.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: CARD })).not.toBeInTheDocument();

      // 이미 끝난 요청의 상한이 뒤늦게 깨어나 실패 문구를 덮어쓰지 않는다.
      await act(async () => {
        jest.advanceTimersByTime(PAST_DELETE_DEADLINE_MS);
      });
      expect(screen.queryByText(DELETE_STALLED_TEXT)).not.toBeInTheDocument();
    });

    /*
      반대쪽 못의 **아래쪽**. 위 두 케이스만으로는 상한을 30ms 로 줄여도 전부 통과한다 —
      즉 "상한이 있다"만 잠그고 "너무 짧지 않다"는 못 잠근다. 상한을 넘기 직전에 답이
      오는 삭제는 그대로 성공해야 한다.
    */
    it("상한 직전에 답이 오면 성공으로 끝난다", async () => {
      let respond = () => {};
      // 상한이 실제로 끊는지 보려면 **signal 을 지키는** fetch 여야 한다. 위 stalledFetch 와
      // 같은 규약을 쓰되, 여기서는 우리가 원할 때 답이 오게 둔다.
      global.fetch = jest.fn(
        (_input: unknown, init?: { signal?: AbortSignal }) =>
          new Promise((resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              const error = new Error("Aborted");
              error.name = "AbortError";
              reject(error);
            });
            respond = () =>
              resolve({
                ok: true,
                status: 204,
                headers: undefined,
                text: async () => "",
              } as unknown as Response);
          }),
      ) as unknown as typeof fetch;
      mockDeleteMedia.mockImplementation(realDeleteMedia);

      const confirm = await askDelete();
      fireEvent.click(within(confirm).getByRole("button", { name: "지우기" }));

      // 상한에 닿기 직전까지 기다린다. 여기서 끊기면 상한이 너무 짧은 것이다.
      await act(async () => {
        jest.advanceTimersByTime(JUST_BEFORE_DELETE_DEADLINE_MS);
      });
      expect(screen.queryByText(DELETE_STALLED_TEXT)).not.toBeInTheDocument();

      await act(async () => {
        respond();
      });
      await waitFor(() => {
        expect(screen.getByText("사진을 지웠어요.")).toBeInTheDocument();
      });
    });
  });

  it("성공 문구는 잠깐 떴다 사라진다", async () => {
    mockDeleteMedia.mockResolvedValue(undefined);

    await confirmDelete();
    expect(screen.getByText("사진을 지웠어요.")).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(PAST_AUTO_DISMISS_MS);
    });

    expect(screen.queryByText("사진을 지웠어요.")).not.toBeInTheDocument();
  });
});

/*
  공유를 누르면 사진 보기 위로 공유 창이 올라온다(2026-11-16 「하단에서 스륵 올라오는 일반적인 거」 + 참고 그림).
  카카오톡·인스타그램은 사진 파일을, 스레드·X·링크 복사는 받는 사람 페이지 링크를 보낸다.
*/
describe("기록 화면의 공유 창", () => {
  afterEach(() => {
    delete window.__HARUCUT_NATIVE__;
    delete window.ReactNativeWebView;
  });

  it("공유를 누르면 그 사진의 공유 창이 뜬다", async () => {
    const viewer = await openViewer();
    await act(async () => {
      fireEvent.click(within(viewer).getByRole("button", { name: "공유" }));
    });

    const sheet = screen.getByRole("dialog", { name: "사진 공유하기" });
    expect(mockCreateMediaShareLink).toHaveBeenCalledWith(ITEM.mediaId);
    expect(within(sheet).getByRole("button", { name: "링크 복사" })).toBeInTheDocument();
  });

  /*
    카카오톡·인스타그램이 넘기는 사진은 보기 주소에서 받는다 — 내려받기 주소는 attachment 라 앱이 사진으로 다루지 않을 수
    있다. 앱에서는 받아 두지 않아도 네이티브가 그 자리에서 받으므로 단추가 바로 눌린다.
  */
  it("카카오톡으로 보내는 사진은 보기 주소에서 받는다", async () => {
    window.__HARUCUT_NATIVE__ = { version: 5, platform: "ios" };
    window.ReactNativeWebView = { postMessage: jest.fn() };
    const viewer = await openViewer();
    await act(async () => {
      fireEvent.click(within(viewer).getByRole("button", { name: "공유" }));
    });
    const sheet = screen.getByRole("dialog", { name: "사진 공유하기" });
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "카카오톡" }));
    });

    const args = mockSharePhoto.mock.calls[0][0] as { getUrl: () => Promise<string>; filename: string };
    await expect(args.getUrl()).resolves.toBe("https://cdn.example.com/media/7.png");
    expect(mockGetMediaDownloadUrl).not.toHaveBeenCalled();
    expect(args.filename).toMatch(/\.png$/);
  });
});

// 사용량 API는 프레임 개수만 준다. 빈 목록을 보관 기간 만료라고 추측하지 않는다.
it("빈 기록에서 확인되지 않은 보관 기간을 단정하지 않는다", async () => {
  await renderEmptyHistory();
  expect(screen.queryByText(/기록만 보여요/)).not.toBeInTheDocument();
  expect(mockGetMyUserInfo).not.toHaveBeenCalled();
});

/*
  카드는 사진·이름·날짜뿐이고, 누르면 크게 본다(기록 카드 시안 C안).
  저장·공유·지우기·이름 바꾸기는 보기 화면에만 있다 — 카드마다 버튼 세 개가 줄을 채웠었다.
*/
describe("기록을 크게 보는 화면", () => {
  const OLDER = {
    mediaId: 6,
    s3Key: "media/6.png",
    displayName: "산에서",
    createdAt: "2026-08-10T10:00:00",
  };

  it("목록 카드에는 버튼이 없고, 누르면 크게 보고, 닫으면 목록으로 돌아간다", async () => {
    await renderHistory();
    expect(screen.queryByRole("button", { name: "공유" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /사진 저장/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: CARD }));

    const viewer = screen.getByRole("dialog", { name: "바다에서" });
    expect(within(viewer).getByText("2026년 8월 15일 토요일")).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: "사진 저장" })).toBeInTheDocument();
    // 뒤로가기(앱의 하드웨어 버튼 포함)가 보기 화면을 닫도록 주소에 남긴다.
    expect(window.location.search).toBe("?photo=7");

    fireEvent.click(within(viewer).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("옆 사진으로 넘기면 주소를 바꿔 끼운다 — 뒤로 한 번이면 목록이다. 최근 것이 뒷번호다", async () => {
    mockListMyMedia.mockResolvedValue([ITEM, OLDER]);
    await renderHistory();
    fireEvent.click(screen.getByRole("button", { name: CARD }));
    const pushedLength = window.history.length;

    // 보기 화면도 목록처럼 최신이 앞이라 다음 장이 지난 사진이다. 번호는 몇 번째로 남긴 기록인지 — 최근 것이 뒷번호.
    let viewer = screen.getByRole("dialog", { name: "바다에서" });
    expect(within(viewer).getByText("2 / 2")).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: "이전 사진" })).toBeDisabled();

    fireEvent.keyDown(document, { key: "ArrowRight" });
    viewer = screen.getByRole("dialog", { name: "산에서" });
    expect(within(viewer).getByText("1 / 2")).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: "다음 사진" })).toBeDisabled();
    expect(window.location.search).toBe("?photo=6");
    expect(window.history.length).toBe(pushedLength);

    fireEvent.click(within(viewer).getByRole("button", { name: "이전 사진" }));
    expect(screen.getByRole("dialog", { name: "바다에서" })).toBeInTheDocument();
  });

  it("최신 사진에서 손가락을 왼쪽으로 밀면 지난 사진이 나온다", async () => {
    mockListMyMedia.mockResolvedValue([ITEM, OLDER]);
    await renderHistory();
    fireEvent.click(screen.getByRole("button", { name: CARD }));
    const photo = screen.getByRole("dialog", { name: "바다에서" }).querySelector(".touch-pan-y");
    if (!photo) throw new Error("swipe area missing");

    // jsdom 의 포인터 이벤트에는 좌표·pointerId 가 실리지 않는다 — 마우스 이벤트에 pointerId 를 붙여 보낸다.
    const pointer = (type: string, clientX: number) =>
      Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId: 1 });
    fireEvent(photo, pointer("pointerdown", 300));
    fireEvent(photo, pointer("pointerup", 120));

    expect(screen.getByRole("dialog", { name: "산에서" })).toBeInTheDocument();
  });

  it("?photo= 주소로 들어오면 목록이 온 뒤 그 사진을 열고, 닫을 때는 주소만 지운다", async () => {
    window.history.replaceState(null, "", "/history?photo=7");
    const back = jest.spyOn(window.history, "back");

    await renderHistory();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));

    // 앞 기록은 이 화면이 쌓은 것이 아니다 — 되돌리면 기록 화면을 떠난다.
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("이름 바꾸기 창에서 화살표 키는 사진을 넘기지 않는다", async () => {
    mockListMyMedia.mockResolvedValue([ITEM, OLDER]);
    const viewer = await openViewer();
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "이름 바꾸기" }));

    fireEvent.keyDown(screen.getByRole("textbox", { name: "기록 이름" }), { key: "ArrowRight" });

    expect(screen.getByRole("dialog", { name: "바다에서" })).toBeInTheDocument();
  });

  it("달력에서 기록 있는 날을 누르면 그날 사진만, 가장 최근 장부터 크게 본다", async () => {
    const SAME_DAY_LATER = { ...ITEM, mediaId: 8, displayName: "저녁에", createdAt: "2026-08-14T20:00:00" };
    mockListMyMedia.mockResolvedValue([SAME_DAY_LATER, ITEM, OLDER]);
    await renderHistory();
    // 달력은 그 달을 따로 받는다 — 받은 뒤에 칸이 채워진다.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "달력" }));
    });
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: "8월 15일 기록 2컷" }));

    // 다른 날(산에서)은 넘겨 볼 목록에 없다. 다음 장(오른쪽)이 그날의 더 이른 사진이다.
    let viewer = screen.getByRole("dialog", { name: "저녁에" });
    expect(within(viewer).getByText("2 / 2")).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: "이전 사진" })).toBeDisabled();
    expect(window.location.search).toBe("?photo=8&day=2026-08-15");

    fireEvent.keyDown(document, { key: "ArrowRight" });
    viewer = screen.getByRole("dialog", { name: "바다에서" });
    expect(within(viewer).getByText("1 / 2")).toBeInTheDocument();
    expect(within(viewer).getByRole("button", { name: "다음 사진" })).toBeDisabled();
    expect(window.location.search).toBe("?photo=7&day=2026-08-15");
  });

});

describe("기록을 나눠 받는다", () => {
  /** 최신이 0번. 30장이 한 페이지(page.tsx 의 PAGE_SIZE). */
  const many = Array.from({ length: 31 }, (_, index) => ({
    mediaId: 100 + index,
    s3Key: `media/${100 + index}.png`,
    displayName: `기록${index}`,
    createdAt: new Date(Date.UTC(2026, 7, 31, 0, 0) - index * 3_600_000).toISOString(),
  }));
  const pages = (page: number, size: number) => ({
    items: many.slice(page * size, page * size + size),
    total: many.length,
  });

  let observed: IntersectionObserverCallback | null = null;
  beforeEach(() => {
    observed = null;
    mockListMyMedia.mockImplementation(async (page: number, size: number) => pages(page, size));
    mockListMyMediaOfMonth.mockImplementation(async (month: string) =>
      many.filter((item) => item.createdAt.startsWith(month)),
    );
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        observed = callback;
      }
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => {
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
  });

  it("처음에는 30장만 받고, 끝에 닿으면 다음 페이지를 붙인다", async () => {
    render(<HistoryPage />);
    await act(async () => {});
    expect(mockListMyMedia).toHaveBeenCalledTimes(1);
    expect(mockListMyMedia).toHaveBeenCalledWith(0, 30);
    expect(screen.queryByRole("button", { name: /^기록30 / })).not.toBeInTheDocument();

    await act(async () => {
      observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    expect(mockListMyMedia).toHaveBeenLastCalledWith(1, 30);
    expect(screen.getByRole("button", { name: /^기록30 / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^기록0 / })).toBeInTheDocument();
  });

  it("받는 사이 다른 기기에서 새 사진이 생겨도 남은 기록을 끝까지 받는다", async () => {
    const hundred = Array.from({ length: 100 }, (_, index) => ({
      ...many[0],
      mediaId: 500 + index,
      displayName: `옛${index}`,
      createdAt: new Date(Date.UTC(2026, 7, 31) - index * 600_000).toISOString(),
    }));
    let server = hundred;
    mockListMyMedia.mockImplementation(async (page: number, size: number) => ({
      items: server.slice(page * size, page * size + size),
      total: server.length,
    }));
    render(<HistoryPage />);
    await act(async () => {});
    // 첫 페이지를 받은 뒤 새 사진 한 장이 맨 앞에 생긴다 — 서버 순서가 한 칸 밀린다.
    server = [{ ...hundred[0], mediaId: 9999, displayName: "새것", createdAt: "2026-09-01T00:00:00Z" }, ...hundred];

    for (let round = 0; round < 6; round += 1) {
      await act(async () => {
        observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    }

    expect(screen.getByRole("button", { name: /^옛99 / })).toBeInTheDocument();
    // 같은 페이지를 되풀이하지 않고 앞으로 나아간다(뒤의 호출은 이 시험이 끊긴 감시자를 계속 부른 것이다).
    expect(mockListMyMedia.mock.calls.slice(0, 4).map(([page]) => page)).toEqual([0, 1, 2, 3]);
  });

  it("다음 페이지를 받는 동안 지운 사진은 늦게 온 응답으로 되살아나지 않는다", async () => {
    render(<HistoryPage />);
    await act(async () => {});
    let resolvePage: (value: unknown) => void = () => {};
    mockListMyMedia.mockImplementationOnce(() => new Promise((resolve) => (resolvePage = resolve)));
    await act(async () => {
      observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    // 받는 중에 기록0 을 지운다.
    mockDeleteMedia.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: /^기록0 / }));
    const viewer = screen.getByRole("dialog", { name: "기록0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    expect(screen.queryByRole("button", { name: /^기록0 / })).not.toBeInTheDocument();

    // 늦게 온 응답은 지우기 전 서버 모습(기록0 포함)이다.
    await act(async () => {
      resolvePage({ items: [many[0], ...many.slice(29)], total: 31 });
    });
    expect(screen.queryByRole("button", { name: /^기록0 / })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^기록30 / })).toBeInTheDocument();
  });

  it("다음 페이지를 받는 동안 지우면 다음 자리를 당긴다 — 한 장도 건너뛰지 않는다", async () => {
    const ninety = Array.from({ length: 90 }, (_, index) => ({
      ...many[0],
      mediaId: 700 + index,
      displayName: `구${index}`,
      createdAt: new Date(Date.UTC(2026, 7, 31) - index * 600_000).toISOString(),
    }));
    let server = ninety;
    let hold: ((value: unknown) => void) | null = null;
    mockListMyMedia.mockImplementation(async (page: number, size: number) => {
      const answer = { items: server.slice(page * size, page * size + size), total: server.length };
      if (page === 1 && hold === null) return new Promise((resolve) => (hold = () => resolve(answer)));
      return answer;
    });
    mockDeleteMedia.mockResolvedValue(undefined);
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {
      observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    // 31~60번째를 받는 중에 첫 사진을 지운다(서버에서도 빠진다). 응답은 지우기 전 모습이다.
    fireEvent.click(screen.getByRole("button", { name: /^구0 / }));
    const viewer = screen.getByRole("dialog", { name: "구0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    server = ninety.slice(1);
    await act(async () => {
      hold?.(undefined);
    });
    for (let round = 0; round < 4; round += 1) {
      await act(async () => {
        observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    }

    // 61번째(구60)도, 마지막(구89)도 있다.
    expect(screen.getByRole("button", { name: /^구60 / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^구89 / })).toBeInTheDocument();
  });

  it("받는 동안 지웠고 서버가 지운 뒤 목록으로 답해도, 경계의 한 장을 빠뜨리지 않는다", async () => {
    const ninety = Array.from({ length: 90 }, (_, index) => ({
      ...many[0],
      mediaId: 800 + index,
      displayName: `경${index}`,
      createdAt: new Date(Date.UTC(2026, 7, 31) - index * 600_000).toISOString(),
    }));
    let server = ninety;
    let hold: (() => void) | null = null;
    mockListMyMedia.mockImplementation((page: number, size: number) => {
      // 응답은 풀려날 때의 서버 모습으로 만든다 — 지운 뒤 목록이다.
      const answer = () => ({ items: server.slice(page * size, page * size + size), total: server.length });
      if (page === 1 && hold === null) return new Promise((resolve) => (hold = () => resolve(answer())));
      return Promise.resolve(answer());
    });
    mockDeleteMedia.mockResolvedValue(undefined);
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {
      observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    fireEvent.click(screen.getByRole("button", { name: /^경0 / }));
    const viewer = screen.getByRole("dialog", { name: "경0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    server = ninety.slice(1);
    await act(async () => {
      hold?.();
    });
    for (let round = 0; round < 5; round += 1) {
      await act(async () => {
        observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    }

    // 경계의 31번째(경30)가 빠지지 않는다.
    expect(screen.getByRole("button", { name: /^경30 / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^경89 / })).toBeInTheDocument();
  });

  it("서버가 지운 뒤 DELETE 응답보다 다음 페이지 응답이 먼저 와도, 경계의 한 장을 빠뜨리지 않는다", async () => {
    const ninety = Array.from({ length: 90 }, (_, index) => ({
      ...many[0],
      mediaId: 900 + index,
      displayName: `순${index}`,
      createdAt: new Date(Date.UTC(2026, 7, 31) - index * 600_000).toISOString(),
    }));
    let server = ninety;
    let holdPage: (() => void) | null = null;
    let holdDelete: (() => void) | null = null;
    mockListMyMedia.mockImplementation((page: number, size: number) => {
      const answer = () => ({ items: server.slice(page * size, page * size + size), total: server.length });
      if (page === 1 && holdPage === null) return new Promise((resolve) => (holdPage = () => resolve(answer())));
      return Promise.resolve(answer());
    });
    // 서버는 곧바로 지우지만 DELETE 응답은 늦게 온다.
    mockDeleteMedia.mockImplementation(() => {
      server = ninety.slice(1);
      return new Promise<void>((resolve) => (holdDelete = () => resolve()));
    });
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {
      observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });

    fireEvent.click(screen.getByRole("button", { name: /^순0 / }));
    const viewer = screen.getByRole("dialog", { name: "순0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    // 다음 페이지 응답이 먼저, DELETE 응답이 나중에 온다.
    await act(async () => {
      holdPage?.();
    });
    await act(async () => {
      holdDelete?.();
    });
    for (let round = 0; round < 5; round += 1) {
      await act(async () => {
        observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    }

    expect(screen.getByRole("button", { name: /^순30 / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^순89 / })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^순0 / })).not.toBeInTheDocument();
  });

  it("크게 보다 앞 사진을 못 받으면 보기 화면 안에서 다시 부른다", async () => {
    render(<HistoryPage />);
    await act(async () => {});
    mockListMyMedia.mockRejectedValueOnce(new Error("network"));
    // 받은 것 중 가장 오래된 사진(기록29)을 열면 앞 사진을 미리 받는다 — 그게 실패한다.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^기록29 / }));
    });
    await act(async () => {});
    const viewer = screen.getByRole("dialog", { name: "기록29" });
    expect(within(viewer).getByText("지난 사진을 불러오지 못했어요.")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(within(viewer).getByRole("button", { name: "다시 불러오기" }));
    });
    await act(async () => {});
    expect(within(screen.getByRole("dialog", { name: "기록29" })).getByText("2 / 31")).toBeInTheDocument();
    expect(screen.queryByText("지난 사진을 불러오지 못했어요.")).not.toBeInTheDocument();
  });

  it("날짜가 붙은 사진 주소로 들어와 그 달을 못 받으면 그리드에서도 말하고 다시 부른다", async () => {
    window.history.replaceState(null, "", "/history?photo=100&day=2026-08-31");
    mockListMyMediaOfMonth.mockRejectedValueOnce(new Error("network"));
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {});
    expect(screen.getByText("사진을 불러오지 못했어요.")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    });
    await act(async () => {});
    expect(mockListMyMediaOfMonth).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: "기록0" })).toBeInTheDocument();
  });

  it("주소에 남은 지난 사진의 달이 달력을 붙잡지 않는다", async () => {
    window.history.replaceState(null, "", "/history?photo=999&day=2026-07-14");
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "달력" }));
    });
    await act(async () => {});
    expect(mockListMyMediaOfMonth).toHaveBeenCalledWith("2026-07");
    expect(mockListMyMediaOfMonth).toHaveBeenCalledWith("2026-08");
    expect(screen.getByText(/이번 달 \d+컷/)).toBeInTheDocument();
  });

  it("다음 페이지가 실패하면 저절로 다시 부르지 않고 「다시 불러오기」를 둔다", async () => {
    render(<HistoryPage />);
    await act(async () => {});
    mockListMyMedia.mockRejectedValueOnce(new Error("network"));
    await act(async () => {
      observed?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(mockListMyMedia).toHaveBeenCalledTimes(2);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    });
    expect(mockListMyMedia).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: /^기록30 / })).toBeInTheDocument();
  });

  it("?photo= 의 사진이 첫 페이지에 없으면 찾을 때까지 받고, 번호는 전체에서 센다", async () => {
    window.history.replaceState(null, "", "/history?photo=130");
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {});

    const viewer = screen.getByRole("dialog", { name: "기록30" });
    expect(within(viewer).getByText("1 / 31")).toBeInTheDocument();
  });

  it("그리드에서 연 최근 사진의 번호도 아직 안 받은 사진까지 센다", async () => {
    render(<HistoryPage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: /^기록0 / }));
    expect(within(screen.getByRole("dialog", { name: "기록0" })).getByText("31 / 31")).toBeInTheDocument();
  });

  it("달력은 그리드 페이지를 더 받지 않고 보는 달만 받는다", async () => {
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "달력" }));
    });
    await act(async () => {});
    expect(mockListMyMedia).toHaveBeenCalledTimes(1);
    expect(mockListMyMediaOfMonth).toHaveBeenCalledWith("2026-08");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "이전 달" }));
    });
    await act(async () => {});
    expect(mockListMyMediaOfMonth).toHaveBeenLastCalledWith("2026-07");
    expect(mockListMyMediaOfMonth).toHaveBeenCalledTimes(2);

    // 받아 둔 달로 돌아오면 다시 부르지 않는다.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "다음 달" }));
    });
    expect(mockListMyMediaOfMonth).toHaveBeenCalledTimes(2);
  });

  it("그 달을 못 받으면 「다시 불러오기」로 다시 부른다", async () => {
    mockListMyMediaOfMonth.mockRejectedValueOnce(new Error("network"));
    render(<HistoryPage />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "달력" }));
    });
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    });
    await act(async () => {});
    expect(mockListMyMediaOfMonth).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/이번 달 \d+컷/)).toBeInTheDocument();
  });
});

describe("기록 찾기(돋보기)", () => {
  const all = Array.from({ length: 5 }, (_, index) => ({
    mediaId: 500 + index,
    s3Key: `media/${500 + index}.png`,
    displayName: index % 2 === 0 ? `바다${index}` : `산${index}`,
    createdAt: new Date(Date.UTC(2026, 10, 30, 3) - index * 86_400_000).toISOString(),
  }));

  beforeEach(() => {
    jest.useFakeTimers();
    mockListMyMedia.mockImplementation(
      async (page: number, size: number, filter?: { title?: string; startDate?: string; endDate?: string }) => {
        const found = filter?.title ? all.filter((item) => item.displayName.includes(filter.title!)) : all;
        return { items: found.slice(page * size, page * size + size), total: found.length };
      },
    );
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function openSearch() {
    render(<HistoryPage />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "기록 찾기" }));
  }

  it("제목을 치고 잠시 멈추면 서버에 이름으로 묻고, 결과만 보여 준다", async () => {
    await openSearch();
    fireEvent.change(screen.getByRole("searchbox", { name: "제목으로 찾기" }), { target: { value: " 바다 " } });
    // 글자마다 부르지 않는다.
    expect(mockListMyMedia).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});

    expect(mockListMyMedia).toHaveBeenLastCalledWith(0, 30, { title: "바다", startDate: "", endDate: "" });
    const results = screen.getByRole("region", { name: "검색 결과" });
    expect(within(results).getByText("3컷")).toBeInTheDocument();
    expect(within(results).getByRole("button", { name: /^바다0 / })).toBeInTheDocument();
    expect(within(results).queryByRole("button", { name: /^산1 / })).not.toBeInTheDocument();
  });

  it("기간을 고르면 날짜를 YYYY-MM-DD 로 넘긴다", async () => {
    await openSearch();
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2026-11-27" } });
    fireEvent.change(screen.getByLabelText("종료일"), { target: { value: "2026-11-30" } });
    await act(async () => {});

    expect(mockListMyMedia).toHaveBeenLastCalledWith(0, 30, {
      title: "",
      startDate: "2026-11-27",
      endDate: "2026-11-30",
    });
  });

  it("시작일이 종료일보다 늦으면 칸을 빨갛게 하고 서버에 묻지 않는다", async () => {
    await openSearch();
    const calls = mockListMyMedia.mock.calls.length;
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2026-11-30" } });
    await act(async () => {});
    const afterStart = mockListMyMedia.mock.calls.length;
    fireEvent.change(screen.getByLabelText("종료일"), { target: { value: "2026-11-01" } });
    await act(async () => {});

    expect(afterStart).toBe(calls + 1);
    expect(mockListMyMedia).toHaveBeenCalledTimes(afterStart);
    expect(screen.getByLabelText("시작일")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("region", { name: "검색 결과" })).not.toBeInTheDocument();
  });

  it("찾는 기록이 없으면 그렇게 말한다", async () => {
    await openSearch();
    fireEvent.change(screen.getByRole("searchbox", { name: "제목으로 찾기" }), { target: { value: "없는이름" } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});

    expect(screen.getByText("찾는 기록이 없어요.")).toBeInTheDocument();
  });

  it("결과에서 연 사진은 결과끼리 넘겨 보고, 닫기를 누르면 검색을 비우고 그리드로 돌아간다", async () => {
    await openSearch();
    fireEvent.change(screen.getByRole("searchbox", { name: "제목으로 찾기" }), { target: { value: "바다" } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});

    fireEvent.click(within(screen.getByRole("region", { name: "검색 결과" })).getByRole("button", { name: /^바다0 / }));
    const viewer = screen.getByRole("dialog", { name: "바다0" });
    expect(within(viewer).getByText("3 / 3")).toBeInTheDocument();
    fireEvent.click(within(viewer).getByRole("button", { name: "닫기" }));

    fireEvent.click(screen.getByRole("button", { name: "찾기 닫기" }));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^산1 / })).toBeInTheDocument();
  });
});

describe("기록 찾기 — 페이지 경계", () => {
  // 31장 이상이라 검색 결과도 두 페이지다. 최신이 0번.
  const make = (count: number, name: (index: number) => string) =>
    Array.from({ length: count }, (_, index) => ({
      mediaId: 700 + index,
      s3Key: `media/${700 + index}.png`,
      displayName: name(index),
      createdAt: new Date(Date.UTC(2026, 10, 30, 12) - index * 3_600_000).toISOString(),
    }));

  let observers: Map<Element, IntersectionObserverCallback>;
  beforeEach(() => {
    jest.useFakeTimers();
    observers = new Map();
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(node: Element) {
        observers.set(node, this.callback);
      }
      disconnect() {
        for (const [node, callback] of observers) if (callback === this.callback) observers.delete(node);
      }
    };
  });
  afterEach(() => {
    jest.useRealTimers();
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
  });

  /** 화면에 붙어 있는 끝 표시를 모두 보인 것으로 친다. */
  async function scrollToEnd(rounds = 4) {
    for (let round = 0; round < rounds; round += 1) {
      await act(async () => {
        for (const [node, callback] of [...observers]) {
          if (node.isConnected) callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
        }
      });
    }
  }

  async function searchFor(text: string) {
    fireEvent.click(screen.getByRole("button", { name: "기록 찾기" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "제목으로 찾기" }), { target: { value: text } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});
  }

  it("검색을 열었다 닫아도 그리드의 이어 받기가 멈추지 않는다", async () => {
    const all = make(45, (index) => `기록${index}`);
    mockListMyMedia.mockImplementation(async (page: number, size: number, filter?: { title?: string }) => {
      const found = filter?.title ? all.filter((item) => item.displayName.includes(filter.title!)) : all;
      return { items: found.slice(page * size, page * size + size), total: found.length };
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("기록1");
    fireEvent.click(screen.getByRole("button", { name: "찾기 닫기" }));
    await act(async () => {});
    await scrollToEnd(2);

    expect(screen.getByRole("button", { name: /^기록44 / })).toBeInTheDocument();
  });

  it("검색 결과에서 검색어와 맞지 않는 이름으로 바꿔도, 다음 페이지 경계의 한 장을 빠뜨리지 않는다", async () => {
    let server = make(40, (index) => `바다${index}`);
    mockListMyMedia.mockImplementation(async (page: number, size: number, filter?: { title?: string }) => {
      const found = filter?.title ? server.filter((item) => item.displayName.includes(filter.title!)) : server;
      return { items: found.slice(page * size, page * size + size), total: found.length };
    });
    const { updateMediaDisplayName } = jest.requireMock("@/lib/userMediaApi") as { updateMediaDisplayName: jest.Mock };
    updateMediaDisplayName.mockImplementation(async (mediaId: number, name: string) => {
      server = server.map((item) => (item.mediaId === mediaId ? { ...item, displayName: name } : item));
      return { mediaId, displayName: name };
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다");

    const results = () => screen.getByRole("region", { name: "검색 결과" });
    fireEvent.click(within(results()).getByRole("button", { name: /^바다0 / }));
    const viewer = screen.getByRole("dialog", { name: "바다0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "이름 바꾸기" }));
    fireEvent.change(screen.getByRole("textbox", { name: "기록 이름" }), { target: { value: "산책" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "저장" }));
    });
    fireEvent.click(within(screen.getByRole("dialog", { name: "산책" })).getByRole("button", { name: "닫기" }));
    await scrollToEnd();

    // 서버 검색 결과에서 한 장 빠져 31번째(바다30)가 첫 페이지 끝으로 당겨졌다 — 그래도 받는다.
    expect(within(results()).getByRole("button", { name: /^바다30 / })).toBeInTheDocument();
    expect(within(results()).getByRole("button", { name: /^바다39 / })).toBeInTheDocument();
  });

  it("다음 검색 페이지를 받는 동안 지우고 응답 순서가 뒤집혀도, 경계의 한 장을 빠뜨리지 않는다", async () => {
    let server = make(40, (index) => `바다${index}`);
    let holdPage: (() => void) | null = null;
    let holdDelete: (() => void) | null = null;
    mockListMyMedia.mockImplementation((page: number, size: number, filter?: { title?: string }) => {
      const answer = () => {
        const found = filter?.title ? server.filter((item) => item.displayName.includes(filter.title!)) : server;
        return { items: found.slice(page * size, page * size + size), total: found.length };
      };
      if (filter?.title && page === 1 && holdPage === null) {
        return new Promise((resolve) => (holdPage = () => resolve(answer())));
      }
      return Promise.resolve(answer());
    });
    mockDeleteMedia.mockImplementation((mediaId: number) => {
      server = server.filter((item) => item.mediaId !== mediaId);
      return new Promise<void>((resolve) => (holdDelete = () => resolve()));
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다");
    await scrollToEnd(1);

    const results = () => screen.getByRole("region", { name: "검색 결과" });
    fireEvent.click(within(results()).getByRole("button", { name: /^바다0 / }));
    const viewer = screen.getByRole("dialog", { name: "바다0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    await act(async () => {
      holdPage?.();
    });
    await act(async () => {
      holdDelete?.();
    });
    await scrollToEnd();

    expect(within(results()).getByRole("button", { name: /^바다30 / })).toBeInTheDocument();
    expect(within(results()).getByRole("button", { name: /^바다39 / })).toBeInTheDocument();
    expect(within(results()).queryByRole("button", { name: /^바다0 / })).not.toBeInTheDocument();
    // 다시 받은 경계의 장은 끝이 아니라 제자리(29 와 31 사이)에 놓인다.
    const order = within(results())
      .getAllByRole("button")
      .map((button) => /바다(\d+)/.exec(button.textContent ?? "")?.[1])
      .filter(Boolean)
      .map(Number);
    expect(order).toHaveLength(39);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });

  it("검색에서 연 사진으로 앞으로가기했는데 검색이 닫혀 있으면, 그리드 목록에서 연다", async () => {
    const all = make(5, (index) => `바다${index}`);
    mockListMyMedia.mockImplementation(async (page: number, size: number, filter?: { title?: string }) => {
      const found = filter?.title ? all.filter((item) => item.displayName.includes(filter.title!)) : all;
      return { items: found.slice(page * size, page * size + size), total: found.length };
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다3");
    fireEvent.click(within(screen.getByRole("region", { name: "검색 결과" })).getByRole("button", { name: /^바다3 / }));
    expect(screen.getByRole("dialog", { name: "바다3" })).toBeInTheDocument();
    const openedState = window.history.state;
    const openedUrl = `${window.location.pathname}${window.location.search}`;

    // 뒤로가기 → 검색 닫기 → 앞으로가기(기록이 되살린 사진 주소와 상태).
    await act(async () => {
      window.history.replaceState({}, "", window.location.pathname);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    fireEvent.click(screen.getByRole("button", { name: "찾기 닫기" }));
    await act(async () => {
      window.history.replaceState(openedState, "", openedUrl);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await act(async () => {});

    // 그리드 목록 다섯 장 중 넷째로 연다.
    const viewer = screen.getByRole("dialog", { name: "바다3" });
    expect(within(viewer).getByText("2 / 5")).toBeInTheDocument();
    window.history.replaceState({}, "", window.location.pathname);
  });

  it("31장 검색에서 다음 페이지가 지우기 때문에 비어 와도, 당겨진 마지막 한 장을 받는다", async () => {
    let server = make(31, (index) => `바다${index}`);
    let holdPage: (() => void) | null = null;
    let holdDelete: (() => void) | null = null;
    mockListMyMedia.mockImplementation((page: number, size: number, filter?: { title?: string }) => {
      const answer = () => {
        const found = filter?.title ? server.filter((item) => item.displayName.includes(filter.title!)) : server;
        return { items: found.slice(page * size, page * size + size), total: found.length };
      };
      if (filter?.title && page === 1 && holdPage === null) {
        return new Promise((resolve) => (holdPage = () => resolve(answer())));
      }
      return Promise.resolve(answer());
    });
    mockDeleteMedia.mockImplementation((mediaId: number) => {
      server = server.filter((item) => item.mediaId !== mediaId);
      return new Promise<void>((resolve) => (holdDelete = () => resolve()));
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다");
    await scrollToEnd(1);

    const results = () => screen.getByRole("region", { name: "검색 결과" });
    fireEvent.click(within(results()).getByRole("button", { name: /^바다0 / }));
    const viewer = screen.getByRole("dialog", { name: "바다0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    await act(async () => {
      holdPage?.();
    });
    await act(async () => {
      holdDelete?.();
    });
    await scrollToEnd();

    expect(within(results()).getByRole("button", { name: /^바다30 / })).toBeInTheDocument();
  });

  it("그리드도 31장에서 다음 페이지가 지우기 때문에 비어 와도, 당겨진 마지막 한 장을 받는다", async () => {
    let server = make(31, (index) => `기록${index}`);
    let holdPage: (() => void) | null = null;
    let holdDelete: (() => void) | null = null;
    mockListMyMedia.mockImplementation((page: number, size: number) => {
      const answer = () => ({ items: server.slice(page * size, page * size + size), total: server.length });
      if (page === 1 && holdPage === null) return new Promise((resolve) => (holdPage = () => resolve(answer())));
      return Promise.resolve(answer());
    });
    mockDeleteMedia.mockImplementation((mediaId: number) => {
      server = server.filter((item) => item.mediaId !== mediaId);
      return new Promise<void>((resolve) => (holdDelete = () => resolve()));
    });
    render(<HistoryPage />);
    await act(async () => {});
    await scrollToEnd(1);

    fireEvent.click(screen.getByRole("button", { name: /^기록0 / }));
    const viewer = screen.getByRole("dialog", { name: "기록0" });
    fireEvent.click(within(viewer).getByRole("button", { name: "더보기" }));
    fireEvent.click(within(viewer).getByRole("button", { name: "지우기" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog", { name: CONFIRM_TITLE })).getByRole("button", { name: "지우기" }));
    });
    await act(async () => {
      holdPage?.();
    });
    await act(async () => {
      holdDelete?.();
    });
    await scrollToEnd();

    expect(screen.getByRole("button", { name: /^기록30 / })).toBeInTheDocument();
  });

  it("첫 목록보다 검색 결과가 먼저 와도, 검색 결과 끝에서 다음 페이지를 받는다", async () => {
    const all = make(40, (index) => `바다${index}`);
    let releaseBase: (() => void) | null = null;
    mockListMyMedia.mockImplementation((page: number, size: number, filter?: { title?: string }) => {
      const found = filter?.title ? all.filter((item) => item.displayName.includes(filter.title!)) : all;
      const answer = { items: found.slice(page * size, page * size + size), total: found.length };
      if (!filter && page === 0 && releaseBase === null) return new Promise((resolve) => (releaseBase = () => resolve(answer)));
      return Promise.resolve(answer);
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다");
    await act(async () => {
      releaseBase?.();
    });
    await scrollToEnd(2);

    expect(within(screen.getByRole("region", { name: "검색 결과" })).getByRole("button", { name: /^바다39 / })).toBeInTheDocument();
  });

  it("둘째 페이지 검색 사진으로 앞으로가기하면, 같은 조건으로 다시 찾은 결과에서 그 페이지까지 받아 연다", async () => {
    const all = make(40, (index) => `바다${index}`);
    mockListMyMedia.mockImplementation(async (page: number, size: number, filter?: { title?: string }) => {
      const found = filter?.title ? all.filter((item) => item.displayName.includes(filter.title!)) : all;
      return { items: found.slice(page * size, page * size + size), total: found.length };
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다");
    await scrollToEnd(1);
    fireEvent.click(within(screen.getByRole("region", { name: "검색 결과" })).getByRole("button", { name: /^바다35 / }));
    const openedState = window.history.state;
    const openedUrl = `${window.location.pathname}${window.location.search}`;

    await act(async () => {
      window.history.replaceState({}, "", window.location.pathname);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    fireEvent.click(screen.getByRole("button", { name: "찾기 닫기" }));
    await searchFor("바다");
    await act(async () => {
      window.history.replaceState(openedState, "", openedUrl);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await act(async () => {});
    await act(async () => {});

    expect(screen.getByRole("dialog", { name: "바다35" })).toBeInTheDocument();
    window.history.replaceState({}, "", window.location.pathname);
  });

  it("검색에서 연 사진으로 앞으로가기했는데 그새 검색어가 바뀌었으면, 그리드 목록에서 연다", async () => {
    const all = make(5, (index) => `바다${index}`);
    mockListMyMedia.mockImplementation(async (page: number, size: number, filter?: { title?: string }) => {
      const found = filter?.title ? all.filter((item) => item.displayName.includes(filter.title!)) : all;
      return { items: found.slice(page * size, page * size + size), total: found.length };
    });
    render(<HistoryPage />);
    await act(async () => {});
    await searchFor("바다3");
    fireEvent.click(within(screen.getByRole("region", { name: "검색 결과" })).getByRole("button", { name: /^바다3 / }));
    const openedState = window.history.state;
    const openedUrl = `${window.location.pathname}${window.location.search}`;

    await act(async () => {
      window.history.replaceState({}, "", window.location.pathname);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    fireEvent.change(screen.getByRole("searchbox", { name: "제목으로 찾기" }), { target: { value: "바다1" } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {});
    await act(async () => {
      window.history.replaceState(openedState, "", openedUrl);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await act(async () => {});

    expect(within(screen.getByRole("dialog", { name: "바다3" })).getByText("2 / 5")).toBeInTheDocument();
    window.history.replaceState({}, "", window.location.pathname);
  });
});
