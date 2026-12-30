"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";

/**
 * 입력 검사는 그 칸을 떠날 때만 보인다(2026-12-30). 치는 도중에는 아직 덜 쓴 값이라 빨갛게 하지 않는다.
 *
 * `watch` 를 칸이나 칸을 감싼 상자에 펼치고, 오류는 `typing` 이 그 칸의 `name` 이 아닐 때만 그린다. 값의 판정은 부르는
 * 쪽이 그대로 하고 여기는 보일 때만 정한다 — 저장 단추를 잠그는 데는 판정을 바로 쓴다.
 */
export function useCheckOnLeave() {
  const [typing, setTyping] = useState<string | null>(null);
  return {
    /** 지금 고치고 있는 칸의 name. 아무 칸도 고치지 않으면 null. */
    typing,
    watch: {
      onChange: (event: FormEvent<HTMLElement>) => setTyping((event.target as HTMLInputElement).name ?? ""),
      onBlur: () => setTyping(null),
      // 엔터로 바로 보내면 칸을 떠나지 않는다. 그때도 무엇이 틀렸는지 보여 준다.
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter") setTyping(null);
      },
    },
  };
}
