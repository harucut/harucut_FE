import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiRequestError } from "@/lib/clientApi";
import { StudioBoothDevices } from "@/components/studio/StudioBoothDevices";

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockReissue = jest.fn();
const mockRevoke = jest.fn();

jest.mock("@/lib/studio/studioApi", () => ({
  ...jest.requireActual("@/lib/studio/studioApi"),
  listBoothDevices: (...args: unknown[]) => mockList(...args),
  createBoothDevice: (...args: unknown[]) => mockCreate(...args),
  reissuePairingCode: (...args: unknown[]) => mockReissue(...args),
  revokeBoothDevice: (...args: unknown[]) => mockRevoke(...args),
}));

const NOW = Date.parse("2026-10-26T10:00:00Z");
const in10min = new Date(NOW + 10 * 60_000).toISOString();

function renderDevices() {
  render(<StudioBoothDevices eventId="Ev1" boothUrl="https://harucut.test/booth" />);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
  mockList.mockResolvedValue([]);
});

afterEach(() => {
  jest.useRealTimers();
});

it("받은 코드에는 그 기기로 찍을 연결 QR 이 있고, 연결된 기기는 마지막 접속을 보여 준다", async () => {
  mockCreate.mockResolvedValue({
    deviceId: "d1",
    name: "입구 부스",
    status: "PENDING_PAIRING",
    pairingCode: "K7QM-3XPA",
    pairingExpiresAt: new Date(Date.now() + 600_000).toISOString(),
  });
  mockList.mockResolvedValue([
    { deviceId: "d2", name: "출구 부스", status: "ACTIVE", lastSeenAt: new Date(Date.now() - 3 * 60_000).toISOString() },
  ]);
  renderDevices();

  expect(await screen.findByText(/마지막 접속 3분 전/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("기기 이름"), { target: { value: "입구 부스" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "기기 추가" }));
  });
  expect(screen.getByRole("img", { name: "입구 부스 연결 QR" })).toBeInTheDocument();

  const writeText = jest.fn(async () => {});
  Object.assign(navigator, { clipboard: { writeText } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
  });
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/booth#pair=K7QM-3XPA"));
  expect(screen.getByRole("button", { name: "주소를 복사했어요" })).toBeInTheDocument();
});

it("기기를 추가하면 받은 연결 코드와 남은 시간을 보여 준다", async () => {
  mockCreate.mockResolvedValue({ deviceId: "d1", name: "입구 부스", status: "PENDING_PAIRING", pairingCode: "K7QM-3XPA", pairingExpiresAt: in10min });
  renderDevices();

  const input = await screen.findByLabelText("기기 이름");
  expect(screen.getByRole("button", { name: "기기 추가" })).toBeDisabled();
  fireEvent.change(input, { target: { value: "입구 부스" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "기기 추가" }));
  });

  expect(mockCreate).toHaveBeenCalledWith("Ev1", "입구 부스");
  expect(screen.getByText("K7QM-3XPA")).toBeInTheDocument();
  // 코드를 띄운 동안 목록을 다시 묻는다 — 아직 연결 대기다.
  mockList.mockResolvedValue([{ deviceId: "d1", name: "입구 부스", status: "PENDING_PAIRING" }]);
  expect(screen.getByText("10분 00초 남음")).toBeInTheDocument();
  await act(async () => {
    jest.advanceTimersByTime(61_000);
  });
  expect(screen.getByText("8분 59초 남음")).toBeInTheDocument();
});

// 새 코드가 쓰이는 순간 지금 기기가 끊긴다 — 연결된 기기에서는 한 번 묻는다.
it("연결된 기기를 바꿀 때는 확인을 받고 새 코드를 받는다", async () => {
  mockList.mockResolvedValue([{ deviceId: "d1", name: "입구 부스", status: "ACTIVE" }]);
  mockReissue.mockResolvedValue({ deviceId: "d1", name: "입구 부스", status: "ACTIVE", pairingCode: "ABCD-EFGH", pairingExpiresAt: in10min });
  renderDevices();

  fireEvent.click(await screen.findByRole("button", { name: "다른 기기로 바꾸기" }));
  expect(mockReissue).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "새 코드 받기" }));
  });
  expect(mockReissue).toHaveBeenCalledWith("d1", expect.anything());
  expect(screen.getByText("ABCD-EFGH")).toBeInTheDocument();
});

it("해제는 확인 뒤에 하고, 해제된 기기에는 버튼을 두지 않는다", async () => {
  mockList.mockResolvedValue([{ deviceId: "d1", name: "입구 부스", status: "ACTIVE" }]);
  mockRevoke.mockResolvedValue({ deviceId: "d1", name: "입구 부스", status: "REVOKED" });
  renderDevices();

  fireEvent.click(await screen.findByRole("button", { name: "해제" }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "해제" }));
  });
  expect(mockRevoke).toHaveBeenCalledWith("d1", expect.anything());
  await waitFor(() => expect(screen.getByText("해제됨")).toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "해제" })).not.toBeInTheDocument();
});

// 회수된 기기는 세지 않는다(백엔드 설정 기본 20대).
it("해제 안 된 기기가 20대면 추가를 막고 해제하면 자리가 난다고 알린다", async () => {
  mockList.mockResolvedValue([
    ...Array.from({ length: 20 }, (_, i) => ({ deviceId: `d${i}`, name: `부스 ${i}`, status: "ACTIVE" })),
    { deviceId: "old", name: "옛 부스", status: "REVOKED" },
  ]);
  renderDevices();
  expect(await screen.findByText(/20대까지 연결할 수 있어요/)).toBeInTheDocument();
  expect(screen.queryByLabelText("기기 이름")).not.toBeInTheDocument();
});

it("서버가 상한(BOOTH-006)으로 막으면 그 문구를 보여 준다", async () => {
  mockCreate.mockRejectedValue(new ApiRequestError({ status: 403, code: "BOOTH-006", apiMessage: "x" }));
  renderDevices();
  fireEvent.change(await screen.findByLabelText("기기 이름"), { target: { value: "입구" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "기기 추가" }));
  });
  expect(screen.getByRole("alert")).toHaveTextContent("부스 기기 수를 다 썼어요");
});

// Codex 리뷰(#536): 화면을 열어 둔 채 다른 태블릿에서 코드를 쓰면 목록이 「연결 대기」로 남았다.
it("코드를 띄워 둔 동안 다시 물어 연결되면 상태를 바꾸고 코드를 걷는다", async () => {
  mockCreate.mockResolvedValue({ deviceId: "d1", name: "입구", status: "PENDING_PAIRING", pairingCode: "K7QM-3XPA", pairingExpiresAt: in10min });
  renderDevices();
  fireEvent.change(await screen.findByLabelText("기기 이름"), { target: { value: "입구" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "기기 추가" }));
  });
  expect(screen.getByText("K7QM-3XPA")).toBeInTheDocument();

  mockList.mockResolvedValue([{ deviceId: "d1", name: "입구", status: "ACTIVE" }]);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(5_000);
  });
  expect(screen.getByText("연결됨")).toBeInTheDocument();
  expect(screen.queryByText("K7QM-3XPA")).not.toBeInTheDocument();
  // 연결된 기기는 교체 확인을 거친다.
  expect(screen.getByRole("button", { name: "다른 기기로 바꾸기" })).toBeInTheDocument();
});

// Codex 리뷰(#536): 확인 창은 도는 동안 닫히지 않아, 응답 없이 멈춘 요청이면 빠져나올 길이 없었다.
it("해제가 응답 없이 멈추면 상한 뒤에 풀고 결과를 모른다고 알린다", async () => {
  mockList.mockResolvedValue([{ deviceId: "d1", name: "입구", status: "ACTIVE" }]);
  mockRevoke.mockImplementation(
    (_id: string, signal?: AbortSignal) =>
      new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
  );
  renderDevices();
  fireEvent.click(await screen.findByRole("button", { name: "해제" }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "해제" }));
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(20_000);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByText(/응답이 늦어 결과를 확인하지 못했어요/)).toBeInTheDocument();
});

it("해제하기 전에 떠난 조회가 늦게 와도 해제한 기기를 되살리지 않는다", async () => {
  const active = { deviceId: "d1", name: "입구", status: "ACTIVE" };
  let releaseSlow: (value: unknown) => void = () => {};
  mockList.mockResolvedValueOnce([active]).mockImplementationOnce(() => new Promise((resolve) => { releaseSlow = resolve; }));
  mockRevoke.mockResolvedValue({ ...active, status: "REVOKED" });
  renderDevices();

  fireEvent.click(await screen.findByRole("button", { name: "해제" }));
  fireEvent.click(screen.getByRole("button", { name: "기기 상태 새로고침" }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "해제" }));
  });
  expect(screen.getByText("해제됨")).toBeInTheDocument();
  await act(async () => releaseSlow([active]));
  expect(screen.getByText("해제됨")).toBeInTheDocument();
});

it("연결을 기다리는 조회는 앞 응답이 온 뒤에만 다시 묻는다", async () => {
  mockCreate.mockResolvedValue({ deviceId: "d1", name: "입구", status: "PENDING_PAIRING", pairingCode: "K7QM-3XPA", pairingExpiresAt: in10min });
  renderDevices();
  fireEvent.change(await screen.findByLabelText("기기 이름"), { target: { value: "입구" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "기기 추가" }));
  });
  let releaseSlow: (value: unknown) => void = () => {};
  mockList.mockImplementationOnce(() => new Promise((resolve) => { releaseSlow = resolve; }));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(20_000);
  });
  expect(mockList).toHaveBeenCalledTimes(2);
  await act(async () => releaseSlow([{ deviceId: "d1", name: "입구", status: "ACTIVE" }]));
  expect(screen.getByText("연결됨")).toBeInTheDocument();
});
