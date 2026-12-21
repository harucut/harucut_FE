import type { MouseEvent, ReactNode } from "react";

/**
 * 화면 시험이 함께 쓰는 대역 컴포넌트. 두 화면 이상이 **글자까지 같은** 대역을 쓸 때만 여기 둔다 —
 * 한 줄짜리(`() => null`)나 화면마다 모양이 다른 대역은 그 시험 파일에 둔다.
 *
 * jest.mock 은 호이스팅되므로 팩토리 안에서 꺼내 쓴다:
 *
 *   jest.mock("@/components/layout/PageHeader", () => ({
 *     PageHeader: jest.requireActual("@/tests/stubs").PageHeaderStub,
 *   }));
 */

/** 제목과 뒤로가기 링크만 그리는 머리 줄(촬영 단계 화면). */
export function PageHeaderStub({
  title,
  backHref,
  backLabel,
  onBackClick,
}: {
  title: ReactNode;
  backHref?: string;
  backLabel?: string;
  onBackClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <div>
      {title}
      {/* 이동은 진짜 Link 가 한다. 여기서는 눌렀을 때 함께 하는 일만 본다. */}
      {backHref ? (
        <a href={backHref} aria-label={backLabel} onClick={(event) => { event.preventDefault(); onBackClick?.(event); }} />
      ) : null}
    </div>
  );
}

/** 로그인·가입 화면의 껍데기. 브랜드 패널은 캔버스(FramePreview)를 그린다 — 폼과 아래 줄만 남긴다. */
export function AuthPageShellStub({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div>
      {children}
      {footer}
    </div>
  );
}
