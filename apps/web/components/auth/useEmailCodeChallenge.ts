"use client";

import { useCallback, useState } from "react";
import { validateEmail } from "@/lib/authValidation";

/** 코드가 유효한 시간. 메일에도 "발송 시점부터 5분간 유효합니다"라고 적혀 나간다. */
const EMAIL_CODE_WINDOW_MS = 5 * 60 * 1000;

/** 5분이 지난 코드. 확인을 누를 때와, 남은 시간이 0이 된 안내 띠(EmailCodeSection)가 같은 말을 쓴다. */
export const EMAIL_CODE_EXPIRED_MESSAGE =
  "인증 시간이 만료되었어요. 코드를 다시 보내 주세요.";

/** 확인을 서버에 보내기 전에 걸린 사유. 어느 칸 아래에 보일지는 화면이 정한다. */
export type EmailCodeRejection = { field: "email" | "code"; message: string };

type Options = {
  /** 코드를 아직 보내지 않았을 때의 안내. 가입과 비밀번호 찾기의 문구가 다르다. */
  notSentMessage: string;
  /**
   * 코드를 보낸 뒤 이메일을 바꿨으면 막는다. 가입 화면만 쓴다 — 비밀번호 찾기는 보낸 뒤
   * 이메일 칸을 잠그므로(`emailLocked`) 이 사다리가 없었다.
   */
  rejectChangedEmail?: boolean;
};

/**
 * 이메일 인증 코드의 **보낸 뒤 ~ 확인 전** 상태 — 코드 칸, 보낸 이메일, 5분 시계.
 *
 * 가입(`useEmailVerification`)과 비밀번호 찾기(`useForgotPasswordFlow`)가 같은 상수와 같은
 * 검사 순서(이메일 형식 → 아직 안 보냄 → 만료 → 빈 코드)를 따로 갖고 있었다. 서버 호출과 오류를
 * 어디에 보이는지는 두 화면이 달라서 여기 넣지 않았다 — 이 훅은 무엇을 부르지도, 오류를 쥐지도 않는다.
 */
export function useEmailCodeChallenge({ notSentMessage, rejectChangedEmail = false }: Options) {
  const [code, setCode] = useState("");
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState<number | null>(null);

  /** 코드를 보냈다 — 시계를 새로 걸고 코드 칸을 비운다. */
  const markSent = useCallback((email: string) => {
    setSentEmail(email);
    setCodeExpiresAt(Date.now() + EMAIL_CODE_WINDOW_MS);
    setCode("");
  }, []);

  /** 시계만 내린다. 코드 칸은 그대로 둔다. */
  const stopClock = useCallback(() => setCodeExpiresAt(null), []);

  const clear = useCallback(() => {
    setSentEmail(null);
    setCodeExpiresAt(null);
    setCode("");
  }, []);

  /** 확인 요청을 보내도 되는가. 걸리면 사유를, 통과하면 null 을 준다. 인자는 앞뒤 공백을 뗀 값이다. */
  const check = useCallback(
    (email: string, enteredCode: string): EmailCodeRejection | null => {
      const emailError = validateEmail(email);
      if (emailError) return { field: "email", message: emailError };

      // 보낸 이메일과 시계는 늘 함께 걸리고 함께 내려간다(markSent·clear). 시계만 봐도 같은 판정이다.
      if (!codeExpiresAt) return { field: "code", message: notSentMessage };

      if (rejectChangedEmail && sentEmail !== email) {
        return { field: "code", message: "이메일이 변경되었어요. 인증 코드를 다시 보내 주세요." };
      }

      if (Date.now() >= codeExpiresAt) return { field: "code", message: EMAIL_CODE_EXPIRED_MESSAGE };

      if (!enteredCode) return { field: "code", message: "인증 코드를 입력해 주세요." };

      return null;
    },
    [codeExpiresAt, notSentMessage, rejectChangedEmail, sentEmail],
  );

  return { code, setCode, sentEmail, codeExpiresAt, markSent, stopClock, clear, check };
}
