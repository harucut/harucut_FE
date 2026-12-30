import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { AuthField } from "@/components/auth/AuthField";

const tooShort = (value: string) => (value.length < 8 ? "8자 이상으로 적어 주세요." : null);

function Form({ error }: { error?: string }) {
  return (
    <form onSubmit={(event) => event.preventDefault()} aria-label="폼">
      <AuthField id="pw" name="pw" label="비밀번호" type="password" error={error} check={tooShort} defaultValue="" />
    </form>
  );
}

it("치는 동안에는 말하지 않고, 칸을 떠날 때 틀린 것을 알린다", () => {
  render(<Form />);
  const input = screen.getByLabelText("비밀번호");
  fireEvent.change(input, { target: { value: "abc" } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  fireEvent.blur(input);
  expect(screen.getByRole("alert")).toHaveTextContent("8자 이상으로 적어 주세요.");
  expect(input).toHaveAttribute("aria-invalid", "true");

  // 다시 고치기 시작하면 걷는다.
  fireEvent.change(input, { target: { value: "abcd" } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("비워 둔 칸을 지나가는 것은 나무라지 않는다", () => {
  render(<Form />);
  fireEvent.blur(screen.getByLabelText("비밀번호"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("보낸 뒤의 오류는 고치기 시작하면 사라지고, 다시 보내면 돌아온다", () => {
  render(<Form error="비밀번호를 확인해 주세요." />);
  const input = screen.getByLabelText("비밀번호");
  expect(screen.getByRole("alert")).toHaveTextContent("비밀번호를 확인해 주세요.");
  fireEvent.change(input, { target: { value: "abcdefghi" } });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.submit(screen.getByRole("form"));
  expect(screen.getByRole("alert")).toHaveTextContent("비밀번호를 확인해 주세요.");
});
