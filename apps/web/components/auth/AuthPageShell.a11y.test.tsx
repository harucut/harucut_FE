import { render } from "@testing-library/react";
import axe from "axe-core";
import { AuthPageShell } from "@/components/auth/AuthPageShell";

describe("AuthPageShell accessibility", () => {
  test("has no obvious accessibility violations", async () => {
    const { container } = render(
      <AuthPageShell title="로그인" description="계정으로 계속 진행하세요">
        <form aria-label="로그인 폼">
          <label htmlFor="email">이메일</label>
          <input id="email" name="email" type="email" />
          <button type="submit">계속</button>
        </form>
      </AuthPageShell>,
    );

    // 색 대비는 jsdom 이 그리지 않아 잴 수 없다 — 그것은 e2e(tests/e2e/accessibility.spec.ts)가 본다.
    const { violations, passes } = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(violations).toEqual([]);
    expect(passes.length).toBeGreaterThan(0);
  });
});
