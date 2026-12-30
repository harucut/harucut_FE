"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft } from "lucide-react";
import { DEMO_PHOTOS } from "@/constants/demoPhotos";
import { FRAME_LAYOUTS } from "@/constants/frameLayouts";
import { getApiErrorDetails, getUserFacingApiErrorMessage } from "@/lib/apiError";
import { frameIdFromFrameType } from "@/lib/frameApi";
import { uploadCaptureInput } from "@/lib/event/captureUpload";
import { toConsentDecisions } from "@/lib/event/consentDecisions";
import {
  forgetParticipant,
  readParticipant,
  saveParticipant,
} from "@/lib/event/credentialStore";
import {
  getParticipantDownload,
  getParticipantSession,
  getPublicEvent,
  listParticipantResults,
  reissueResultAccess,
  revokeResultAccess,
  startByodSession,
  startCaptureRun,
  submitConsents,
  submitEventCompose,
} from "@/lib/event/eventApi";
import type {
  CaptureRun,
  ConsentItem,
  EventFrameRef,
  LayoutType,
  ParticipantJob,
  PublicEvent,
} from "@/lib/event/types";
import { CaptureScreen } from "@/components/capture/CaptureScreen";
import { useShootingCamera, type CameraProblemKind, type CaptureSlot } from "@/components/capture/useShootingCamera";
import { FrameSelectPanel } from "@/components/frame/FrameSelectPanel";
import { useGuestTrialStore } from "@/lib/guestTrialStore";
import { toggleIndexInSlots } from "@/lib/selection";
import { dataUrlToFile } from "@/lib/themeEditorDraft";
import {
  EventActionBar,
  EventButton,
  EventCompactHeader,
  EventContact,
  EventLogo,
  EventSurface,
  EventTitle,
  useEventCopy,
} from "@/components/participation/EventSurface";
import { useUnsavedWorkGuard } from "@/hooks/useUnsavedWorkGuard";
import { stashResultHandoff } from "@/lib/event/resultHandoff";
import { copyText, saveImageFromSignedUrl, saveImageMessage } from "@/lib/share";
import { detectInAppBrowser, openInExternalBrowser } from "@/lib/externalBrowser";
import { getNativeSaveErrorMessage } from "@/lib/nativeBridge";
import { composeFailureCopy } from "@/lib/composeFailure";
import { freeTextErrorMessage, localFreeTextProblem, normalizeFreeText } from "@/lib/event/freeText";
import { safeAssetUrl } from "@/lib/event/pageTheme";
import { FreeTextComposer, type FreeTextValue } from "@/components/participation/FreeTextComposer";
import { FrameWithPhotos, frameFitStyle, rotatedPhotos } from "@/components/participation/FrameWithPhotos";
import { Sentences } from "@/components/ui/Sentences";
import { Busy } from "@/components/ui/Busy";

/**
 * 개인 휴대폰 참가 `/e/{slug}`(기획 R5 4절, ADR-0007 §5).
 *
 *  - 참가 입력은 촬영만이다(CAMERA_ONLY). 갤러리·파일 선택·붙여넣기 경로를 두지 않는다.
 *  - 참가자 자격은 이 행사에만 묶인 토큰이다(credentialStore). 회원 쿠키·개인 촬영 저장소와 섞지 않는다.
 *  - 촬영본은 메모리에만 둔다. 서버 접수 전에는 보관 완료라고 말하지 않는다.
 *  - 레이아웃·프레임은 서버가 준 목록만 쓴다. 하나뿐이면 고르는 단계를 건너뛴다.
 */
type Step =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "intro" }
  | { kind: "consent" }
  | { kind: "home" }
  | { kind: "frame" }
  | { kind: "capture" }
  | { kind: "sending"; progress: string };

type Session = { token: string; participantId: string; expiresAt: string };

/** 프레임 칸 수 — 찍은 8장 중 고르는 장수. */
const SHOT_COUNT = 4;

/**
 * 참가자에게 보이는 오류 문구. ENT-004 의 공용 문구는 주최자에게 하는 말(「이용권에 이 기능이 없어요. 하루컷에 문의」)이라
 * 참가자 화면에 그대로 내지 않는다 — 참가자가 할 수 있는 일을 말하고, 하루컷 이름도 꺼내지 않는다(R5 18절).
 */
export function participantErrorMessage(cause: unknown, fallback: string) {
  if (getApiErrorDetails(cause).code === "ENT-004") return "지금은 촬영할 수 없어요. 행사 담당자에게 문의해 주세요.";
  return getUserFacingApiErrorMessage(cause, fallback);
}

const NOT_READY_MESSAGE = "이 행사는 아직 촬영 준비 중이에요. 행사 담당자에게 문의해 주세요.";

/** 자격이 없을 때의 첫 화면. 부스 전용이거나, 촬영 시간인데 고를 프레임이 없으면 들어갈 수 없다. */
function firstStepOf(event: PublicEvent): Step {
  if (!event.byodEnabled) return { kind: "unavailable", message: "이 행사는 현장 부스에서만 참여할 수 있어요." };
  if (event.captureOpen && sortedFrames(event).length === 0) return { kind: "unavailable", message: NOT_READY_MESSAGE };
  return { kind: "intro" };
}

export function sortedFrames(event: PublicEvent): EventFrameRef[] {
  const allowed = new Set(event.allowedLayouts);
  return [...event.frames]
    .filter((frame) => allowed.has(frame.layoutType))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

function defaultFrameOf(event: PublicEvent) {
  const list = sortedFrames(event);
  return list.find((f) => f.isDefault) ?? list[0] ?? null;
}

/**
 * 이 행사에서 더 찍을 수 없는 이유인가. 행사 마감(EVENT-001), 공간 정지(EVENT-006), 촬영 한도 소진·이용권 끝(ENT-002),
 * 기능 권한 회수(ENT-004).
 */
function isCaptureClosed(code: string | undefined) {
  return code === "EVENT-001" || code === "EVENT-006" || code === "ENT-002" || code === "ENT-004";
}

/** 홈의 「만드는 중」 사진을 다시 묻는 간격과 횟수(5초 × 24 = 2분). */
export const RESULT_POLL_MS = 5_000;
const RESULT_POLL_LIMIT = 24;

export function EventParticipation({ slug, initialEvent = null }: { slug: string; initialEvent?: PublicEvent | null }) {
  const router = useRouter();
  // 서버가 받아 둔 행사가 있으면 첫 화면부터 그 행사의 모습이다. 저장된 자격이 있는지는 브라우저에서만 안다.
  const [event, setEvent] = useState<PublicEvent | null>(initialEvent);
  const [step, setStep] = useState<Step>(() => (initialEvent ? firstStepOf(initialEvent) : { kind: "loading" }));
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 서버를 기다리는 동안 버튼이 말없이 있으면 연타한다.
  const [busy, setBusy] = useState(false);
  const [frame, setFrame] = useState<EventFrameRef | null>(() => (initialEvent ? defaultFrameOf(initialEvent) : null));
  const [results, setResults] = useState<ParticipantJob[]>([]);
  // 결과 목록 응답이 늦게 오면 그사이 자격이 바뀌었을 수 있다(401 뒤 새 참여). 요청 당시 자격이 지금 것일 때만 반영한다.
  const sessionTokenRef = useRef<string | null>(null);
  useEffect(() => {
    sessionTokenRef.current = session?.token ?? null;
  }, [session]);

  const frames = useMemo(() => (event ? sortedFrames(event) : []), [event]);

  /*
    「만드는 중」 사진은 서버에서 완성돼도 화면이 모른다 — 목록은 세션 복원·동의 때 한 번만 받아, 새로고침 말고는
    사진을 받을 길이 없었다(Codex 리뷰 #523). 홈에 만드는 중인 사진이 있는 동안 다시 묻는다. 합성이 오래 걸리는
    경우를 위해 상한을 두고, 그 뒤에는 「다시 확인」으로 묻는다.
  */
  const hasPending = step.kind === "home" && results.some((job) => job.status === "PENDING");
  const pendingPollsRef = useRef(0);
  useEffect(() => {
    if (!hasPending || !session || !event) return;
    pendingPollsRef.current = 0;
    let cancelled = false;
    const token = session.token;
    const timer = window.setInterval(() => {
      pendingPollsRef.current += 1;
      if (pendingPollsRef.current > RESULT_POLL_LIMIT) {
        window.clearInterval(timer);
        return;
      }
      void listParticipantResults(token, event.eventId)
        .then((list) => {
          if (!cancelled && sessionTokenRef.current === token) setResults(list);
        })
        .catch(() => {});
    }, RESULT_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hasPending, session, event]);

  const showUnavailable = useCallback((cause: unknown, fallback: string) => {
    // 없는 행사는 일반 문구(「요청한 정보를 찾을 수 없어요」)보다 무엇을 하면 되는지 말하는 쪽이 낫다.
    const notFound = getApiErrorDetails(cause).status === 404;
    setStep({ kind: "unavailable", message: notFound ? fallback : participantErrorMessage(cause, fallback) });
  }, []);

  /** 참가자 자격이 끝났다(만료·회수). 이 행사의 자격만 버리고 처음으로 돌아간다. */
  const resetSession = useCallback((eventId: string) => {
    forgetParticipant(eventId);
    sessionTokenRef.current = null;
    setSession(null);
    // 자격이 끝났으면 그 자격으로 받은 결과 목록도 버린다(다음 참여에 이어 보이지 않게).
    setResults([]);
    setStep({ kind: "intro" });
  }, []);

  /**
   * 이 행사에서 만든 결과 목록을 다시 받는다. 실패하면 **있던 목록을 그대로 둔다** — 일시적인 오류로 완성 사진이
   * 사라지면 PENDING 이 없어져 자동 확인도 멈추고, 「다시 확인」도 목록 안에만 있어 다시 누를 수 없다(Codex #541).
   */
  const loadResults = useCallback(async (token: string, eventId: string): Promise<ParticipantJob[] | null> => {
    try {
      const list = await listParticipantResults(token, eventId);
      // 그사이 자격이 바뀌었으면 이전 자격의 목록을 새 화면에 붙이지 않는다.
      if (sessionTokenRef.current === token) setResults(list);
      return list;
    } catch {
      return null;
    }
  }, []);

  // 행사 정보 → 저장된 자격이 있으면 세션 복원. 서버가 받아 둔 행사가 있으면 다시 묻지 않는다.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      let loaded: PublicEvent;
      if (initialEvent) {
        loaded = initialEvent;
      } else {
        try {
          loaded = await getPublicEvent(slug, controller.signal);
        } catch (cause) {
          if (controller.signal.aborted) return;
          showUnavailable(cause, "행사를 찾을 수 없어요. 받은 링크를 다시 확인해 주세요.");
          return;
        }
        if (controller.signal.aborted) return;
        setEvent(loaded);
        setFrame(defaultFrameOf(loaded));
      }
      const first = firstStepOf(loaded);
      if (first.kind === "unavailable") {
        setStep(first);
        return;
      }

      const stored = readParticipant(loaded.eventId);
      if (!stored) {
        setStep(first);
        return;
      }
      // 이어 갈 자격이 있다. 확인이 끝나기 전에 「참여하기」를 눌러 새 참가자가 생기지 않게 한다.
      setStep({ kind: "loading" });
      try {
        const state = await getParticipantSession(stored.token, controller.signal);
        if (controller.signal.aborted) return;
        sessionTokenRef.current = stored.token;
        setSession(stored);
        if (state.status === "ACTIVE") {
          setStep({ kind: "home" });
          void loadResults(stored.token, loaded.eventId);
        } else {
          setStep({ kind: "consent" });
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (getApiErrorDetails(cause).status === 401) resetSession(loaded.eventId);
        else showUnavailable(cause, "참여 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
    })();
    return () => controller.abort();
  }, [slug, initialEvent, showUnavailable, resetSession, loadResults]);

  /**
   * 주최자가 다시 게시했다. 받아 둔 테마·프레임·동의를 새로 받는다. 고른 프레임이 빠졌으면 다시 고르게 한다.
   * 못 받으면 지금 값을 둔다 — 서버가 접수에서 다시 본다.
   */
  const refreshEvent = useCallback(
    async (options: { reselectIfMissing?: boolean } = {}) => {
      try {
        const latest = await getPublicEvent(slug);
        setEvent(latest);
        const list = sortedFrames(latest);
        const kept = list.find((f) => f.frameVersionId === frame?.frameVersionId) ?? null;
        setFrame(kept ?? defaultFrameOf(latest));
        if (options.reselectIfMissing && !kept && list.length > 1) setStep({ kind: "frame" });
        return latest;
      } catch {
        return null;
      }
    },
    [slug, frame],
  );

  useEffect(() => {
    if (event) document.title = event.name;
  }, [event]);

  const onJoin = async () => {
    if (!event) return;
    setError(null);
    setBusy(true);
    try {
      const issued = await startByodSession(slug);
      const stored = { token: issued.participantToken, participantId: issued.participantId, expiresAt: issued.expiresAt };
      saveParticipant(event.eventId, stored);
      sessionTokenRef.current = stored.token;
      setSession(stored);
      setStep({ kind: "consent" });
    } catch (cause) {
      const { code } = getApiErrorDetails(cause);
      // EVENT-006: 공간 소유자가 모두 정지돼 이 행사가 참여를 받지 않는다(서버가 captureOpen=false 로도 알린다).
      if (code === "EVENT-001" || code === "EVENT-002" || code === "EVENT-006" || code === "ENT-004") showUnavailable(cause, "지금은 참여할 수 없어요.");
      else setError(getUserFacingApiErrorMessage(cause, "참여를 시작하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  };

  const onStartShooting = () => {
    setError(null);
    setNotice(null);
    setStep(frames.length > 1 ? { kind: "frame" } : { kind: "capture" });
  };

  const onWithdrawConsent = async (item: ConsentItem) => {
    if (!event || !session) return;
    setError(null);
    setNotice(null);
    try {
      await submitConsents(session.token, event.eventId, [{ code: item.code, version: item.version, decision: "WITHDRAWN" }]);
      setNotice(`「${item.title}」 동의를 철회했어요.`);
    } catch (cause) {
      if (getApiErrorDetails(cause).status === 400) void refreshEvent();
      setError(getUserFacingApiErrorMessage(cause, "철회하지 못했어요. 잠시 후 다시 시도해 주세요."));
    }
  };

  const onConsent = async (decisions: Record<string, boolean>) => {
    if (!event || !session) return;
    setError(null);
    setBusy(true);
    try {
      const { status } = await submitConsents(session.token, event.eventId, toConsentDecisions(event.consentItems, decisions));
      if (status !== "ACTIVE") {
        setError("필수 안내에 동의하면 촬영할 수 있어요.");
        return;
      }
      // 방금 동의한 사람에게 버튼 하나뿐인 화면을 또 보이지 않는다. 받을 사진이 있거나 촬영 시간이 아닐 때만 홈으로 간다.
      const list = await loadResults(session.token, event.eventId);
      if (event.captureOpen && (!list || list.length === 0)) onStartShooting();
      else setStep({ kind: "home" });
    } catch (cause) {
      const { status } = getApiErrorDetails(cause);
      if (status === 401) resetSession(event.eventId);
      else if (status === 400) {
        // 동의 문구의 판이 바뀌었다(재게시). 옛 문구로는 받지 않으니 새 문구를 보여 주고 다시 묻는다.
        await refreshEvent();
        setError("안내가 바뀌었어요. 다시 확인해 주세요.");
      } else setError(getUserFacingApiErrorMessage(cause, "동의를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  };

  const goToResult = useCallback(
    (resultToken: string, _run?: CaptureRun, photos?: Blob[]) => {
      if (event) {
        stashResultHandoff({
          token: resultToken,
          eventName: event.name,
          theme: event.theme,
          eventPath: `/e/${slug}`,
          // 합성을 기다리는 동안 방금 찍은 네 장을 프레임에 넣어 보여 준다. 메모리로만 넘긴다.
          photos,
          frame: frame ?? undefined,
        });
      }
      // 결과 링크는 fragment 로만 옮긴다(경로·쿼리에 싣지 않는다).
      router.push(`/r#${resultToken}`);
    },
    [router, event, slug, frame],
  );

  const onShareResult = async (jobId: number) => {
    if (!session) return;
    try {
      const { resultToken } = await reissueResultAccess(session.token, jobId);
      goToResult(resultToken);
    } catch (cause) {
      setError(getUserFacingApiErrorMessage(cause, "결과 링크를 만들지 못했어요."));
    }
  };

  const onRevokeResult = async (jobId: number) => {
    if (!session) return;
    setError(null);
    setNotice(null);
    try {
      await revokeResultAccess(session.token, jobId);
      setNotice("이 사진의 링크를 모두 끊었어요. 받은 사람은 더 볼 수 없어요. 다시 보내려면 「보기」로 새 링크를 만들어 주세요.");
    } catch (cause) {
      setError(getUserFacingApiErrorMessage(cause, "링크를 끊지 못했어요. 잠시 후 다시 눌러 주세요."));
    }
  };

  const onDownloadResult = async (jobId: number) => {
    if (!session) return;
    setError(null);
    setNotice(null);
    try {
      const { url } = await getParticipantDownload(session.token, jobId);
      const saved = await saveImageFromSignedUrl(url, `${event?.name ?? "행사 사진"}.jpg`);
      setNotice(saveImageMessage(saved));
    } catch (cause) {
      setError(getNativeSaveErrorMessage(cause) ?? getUserFacingApiErrorMessage(cause, "사진을 내려받지 못했어요."));
    }
  };

  // 처음 화면과 돌아온 화면은 행사 이름이 주인공이고, 그 뒤 단계는 할 일이 주인공이라 이름을 작게 둔다.
  const heroStep = step.kind === "intro" || step.kind === "home" || step.kind === "loading" || step.kind === "unavailable";
  const eventName = event?.name ?? "행사 촬영";

  return (
    <EventSurface theme={event?.theme} className="flex min-h-dvh flex-col items-center">
      <div className="flex w-full max-w-md flex-1 flex-col gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))]">
        {heroStep ? (
          <EventLogo />
        ) : (
          <EventCompactHeader name={eventName} />
        )}

        {step.kind === "loading" ? (
          <>
            <h1 className="sr-only">{eventName}</h1>
            <p role="status" className="ev-scrim text-[15px] text-(--ev-muted)">행사 정보를 불러오고 있어요…</p>
          </>
        ) : null}

        {step.kind === "unavailable" ? (
          <div className="flex flex-1 flex-col justify-center gap-3 pb-[40svh]">
            <div className="ev-readable flex flex-col gap-3">
              <EventTitle>{eventName}</EventTitle>
              <p role="alert" className="text-[16px] leading-relaxed text-(--ev-muted)"><Sentences text={step.message} /></p>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="ev-scrim text-[14px] font-semibold text-(--ev-danger)"><Sentences text={error} /></p>
        ) : null}
        {notice ? (
          <p role="status" className="ev-scrim text-[14px] font-semibold"><Sentences text={notice} /></p>
        ) : null}

        {step.kind === "intro" && event ? (
          <IntroStep event={event} frames={frames} busy={busy} onJoin={() => void onJoin()} />
        ) : null}

        {step.kind === "consent" && event ? (
          <ConsentStep
            // 재게시로 문구가 바뀌면 앞서 고른 체크를 비운다. 새 문구에 대한 동의가 아니다.
            key={event.experienceVersion}
            items={event.consentItems}
            busy={busy}
            onSubmit={(decisions) => void onConsent(decisions)}
          />
        ) : null}

        {step.kind === "home" && event ? (
          <HomeStep
            event={event}
            frames={frames}
            results={results}
            onStart={onStartShooting}
            onShare={(jobId) => void onShareResult(jobId)}
            onDownload={(jobId) => void onDownloadResult(jobId)}
            onRevoke={(jobId) => void onRevokeResult(jobId)}
            onWithdraw={(item) => void onWithdrawConsent(item)}
            onRefresh={() => {
              if (!session) return;
              setError(null);
              void loadResults(session.token, event.eventId).then((list) => {
                if (!list) setError("사진 목록을 다시 확인하지 못했어요. 잠시 후 다시 눌러 주세요.");
              });
            }}
          />
        ) : null}

        {step.kind === "frame" ? (
          <FrameStep
            frames={frames}
            selected={frame}
            onSelect={setFrame}
            onNext={() => setStep({ kind: "capture" })}
          />
        ) : null}

        {(step.kind === "capture" || step.kind === "sending") && event && session && frame ? (
          <CaptureAndSend
            event={event}
            token={session.token}
            frame={frame}
            sending={step.kind === "sending" ? step.progress : null}
            onProgress={(progress) => setStep(progress ? { kind: "sending", progress } : { kind: "capture" })}
            onDone={goToResult}
            onLeave={() => {
              if (frames.length > 1) setStep({ kind: "frame" });
              else {
                setStep({ kind: "home" });
                void loadResults(session.token, event.eventId);
              }
            }}
            onSessionEnded={() => resetSession(event.eventId)}
            onRunOpened={(run) => {
              // 받아 둔 행사보다 새 판으로 회차가 열렸다. 테마·프레임을 맞춘다.
              if (run.experienceVersion !== event.experienceVersion) void refreshEvent({ reselectIfMissing: true });
            }}
            onConsentRequired={() => {
              // 재게시로 새 필수 동의가 생겼다. 최신 동의 항목을 받아 다시 묻는다. 못 받으면 있는 항목으로 묻고 서버가 다시 본다.
              void refreshEvent().finally(() => setStep({ kind: "consent" }));
            }}
            onFrameRejected={() => {
              // 고른 프레임이 게시본에서 빠졌다. 찍은 사진은 그 프레임 칸에 맞춘 것이라 새로 찍는다.
              void refreshEvent().finally(() => {
                setError("프레임이 바뀌었어요. 다시 골라 찍어 주세요.");
                setStep(frames.length > 1 ? { kind: "frame" } : { kind: "home" });
              });
            }}
            onUnavailable={(cause) => {
              // 촬영 한도(ENT-002)는 새 촬영만 막는다 — 이미 만든 사진은 받을 수 있어야 하니 홈으로 돌아가 알린다(Codex #545).
              if (getApiErrorDetails(cause).code === "ENT-002") {
                setError(getUserFacingApiErrorMessage(cause, "지금은 촬영이 마감됐어요."));
                setStep({ kind: "home" });
                void loadResults(session.token, event.eventId);
                return;
              }
              showUnavailable(cause, "지금은 촬영할 수 없어요.");
            }}
          />
        ) : null}
      </div>
    </EventSurface>
  );
}

/**
 * 첫 화면의 그림. 지금 참가자가 받게 될 프레임을 실물처럼 놓는다 — 행사가 고른 프레임이 곧 이 행사의 얼굴이다.
 * 칸에는 예시 사진을 넣어 찍으면 무엇이 나오는지 바로 보이게 한다. 빈 칸은 불러오다 실패한 화면처럼 보인다.
 * 둘 이상이면 두 장을 겹쳐 고를 수 있다는 것까지 보여 준다. 프레임 그림이 없으면 자리를 비워 글자가 내려온다.
 * 그림은 장식이라 스크린리더에는 숨긴다(프레임 이름은 고르는 단계에서 읽힌다).
 */
export function FrameShowcase({ frames, className = "min-h-[38svh] flex-1" }: { frames: EventFrameRef[]; className?: string }) {
  const shown = frames.filter((frame) => frame.previewUrl).slice(0, 2);
  if (shown.length === 0) return <div aria-hidden className="flex-1" />;
  return (
    <div className={`relative ${className}`}>
      {shown.map((frame, index) => (
        <div
          key={frame.frameVersionId}
          aria-hidden
          className={`absolute inset-y-3 flex items-center justify-center [container-type:size] ${
            shown.length === 1 ? "inset-x-0" : index === 0 ? "left-0 w-[56%] -rotate-[5deg]" : "right-0 w-[56%] rotate-[4deg]"
          }`}
        >
          <FrameWithPhotos
            frame={frame}
            photos={rotatedPhotos(DEMO_PHOTOS, index * 2)}
            className="drop-shadow-[0_18px_28px_rgba(0,0,0,0.22)]"
            style={frameFitStyle(frame.layoutType)}
          />
        </div>
      ))}
      <p className="absolute bottom-0 left-0 rounded-full bg-black/65 px-2.5 py-1 text-[clamp(0.6875rem,1.5vmin,0.875rem)] font-medium leading-none text-white">
        예시 사진
      </p>
    </div>
  );
}

function ConsentSummary({ items }: { items: ConsentItem[] }) {
  const notes = items.filter((item) => item.required && item.body);
  if (notes.length === 0) return null;
  return (
    <details className="text-[13px] text-(--ev-muted)">
      <summary className="flex min-h-11 cursor-pointer items-center justify-center font-semibold underline underline-offset-4">
        사진은 누가 받고, 얼마나 보관하나요?
      </summary>
      <div className="flex flex-col gap-2 pb-2">
        {notes.map((item) => (
          <p key={item.code} className="whitespace-pre-line leading-relaxed">{item.body}</p>
        ))}
      </div>
    </details>
  );
}

export function IntroStep({ event, frames, busy, onJoin }: { event: PublicEvent; frames: EventFrameRef[]; busy: boolean; onJoin: () => void }) {
  const welcome = useEventCopy("welcome", "휴대폰 카메라로 네 컷을 찍어 행사 사진을 만들어요.");
  // 촬영 시간이 아니면 새 참가자는 할 일이 없다(EVENT-001). 이미 찍은 사람이 사진을 찾는 길을 말한다.
  const closed = useEventCopy("closed", "지금은 촬영 시간이 아니에요. 찍은 사진은 그때 받은 결과 링크로 다시 받을 수 있어요.");
  return (
    <section className="ev-step flex flex-1 flex-col gap-4">
      <FrameShowcase frames={frames} />
      <div className="ev-readable flex flex-col gap-2">
        <EventTitle>{event.name}</EventTitle>
        <p className="break-keep text-[16px] leading-relaxed text-(--ev-muted)">{event.captureOpen ? welcome : closed}</p>
        {event.captureOpen ? null : <EventContact />}
      </div>
      <EventActionBar>
        {event.captureOpen ? (
          <EventButton onClick={onJoin} disabled={busy} aria-busy={busy}>
            {busy ? <Busy>잠시만요</Busy> : "참여하기"}
          </EventButton>
        ) : null}
        {event.captureOpen ? (
          <p className="break-keep text-center text-[12px] leading-relaxed text-(--ev-muted)">
            <Sentences text="이 기기에서 찍은 사진은 이 브라우저로 다시 들어오면 볼 수 있어요. 결과 링크를 저장해 두면 다른 기기에서도 받아요." />
          </p>
        ) : null}
        <ConsentSummary items={event.consentItems} />
      </EventActionBar>
    </section>
  );
}

export function ConsentStep({
  items,
  onSubmit,
  busy = false,
  variant = "phone",
}: {
  items: ConsentItem[];
  onSubmit: (decisions: Record<string, boolean>) => void;
  busy?: boolean;
  variant?: "phone" | "booth";
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const intro = useEventCopy("consentIntro", "사진을 받는 곳과 쓰는 목적, 보관 기간을 확인해 주세요.");
  const missingRequired = items.some((item) => item.required && !checked[item.code]);
  const booth = variant === "booth";
  return (
    <section className="ev-step flex flex-1 flex-col gap-4">
      <h2 className={`ev-readable break-keep font-extrabold leading-snug tracking-[-0.01em] ${booth ? "text-[clamp(1.5rem,4vmin,2.5rem)]" : "text-[18px]"}`}>
        {intro}
      </h2>
      <ul className="flex flex-col gap-2.5">
        {items.map((item) => (
          <li key={`${item.code}:${item.version}`}>
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-2xl border border-(--ev-border) bg-(--ev-card) transition-colors duration-150 has-checked:border-(--ev-accent) ${booth ? "p-6" : "p-4"}`}
            >
              <input
                type="checkbox"
                checked={Boolean(checked[item.code])}
                onChange={(e) => setChecked((prev) => ({ ...prev, [item.code]: e.target.checked }))}
                className={`mt-0.5 shrink-0 ${booth ? "size-7" : "size-5.5"}`}
              />
              <span className="flex min-w-0 flex-col gap-1">
                <span className={`break-keep font-bold ${booth ? "text-[clamp(1.125rem,2.6vmin,1.5rem)]" : "text-[15px]"}`}>
                  <span className="font-semibold text-(--ev-muted)">{item.required ? "필수 " : "선택 "}</span>
                  {item.title}
                </span>
                {item.body ? (
                  <span className={`whitespace-pre-line leading-relaxed text-(--ev-muted) ${booth ? "text-[clamp(0.9375rem,2vmin,1.125rem)]" : "text-[13px]"}`}>
                    {item.body}
                  </span>
                ) : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <EventActionBar>
        <EventButton size={booth ? "booth" : "lg"} disabled={missingRequired || busy} aria-busy={busy} onClick={() => onSubmit(checked)}>
          {busy ? <Busy>잠시만요</Busy> : "동의하고 계속"}
        </EventButton>
      </EventActionBar>
    </section>
  );
}

export function HomeStep({
  event,
  frames,
  results,
  onStart,
  onShare,
  onDownload,
  onRevoke,
  onWithdraw,
  onRefresh,
}: {
  event: PublicEvent;
  frames: EventFrameRef[];
  results: ParticipantJob[];
  onStart: () => void;
  onShare: (jobId: number) => void;
  onDownload: (jobId: number) => void;
  /** 잘못 보낸 링크를 거두는 길(R5 206줄). 한 번 더 눌러야 끊는다. */
  onRevoke: (jobId: number) => void;
  /** 선택 동의를 거두는 길(R5 645줄). 필수 동의는 촬영의 조건이라 여기 없다. */
  onWithdraw: (item: ConsentItem) => void;
  onRefresh: () => void;
}) {
  const optionalItems = event.consentItems.filter((item) => !item.required);
  // 화면을 연 때를 기준으로 본다. 그려질 때마다 시계를 읽으면 같은 입력에 다른 화면이 나온다.
  const [openedAt] = useState(() => Date.now());
  const closed = useEventCopy("closed", "지금은 촬영 시간이 아니에요.");
  const welcome = useEventCopy("welcome", "휴대폰 카메라로 네 컷을 찍어 행사 사진을 만들어요.");
  const hasResults = results.length > 0;
  const [revokeArmed, setRevokeArmed] = useState<number | null>(null);
  // 한 번 눌러 둔 끊기는 잠시 뒤 풀린다. iOS 는 버튼에 포커스를 주지 않아 blur 만으로는 풀리지 않는다.
  useEffect(() => {
    if (revokeArmed === null) return;
    const timer = window.setTimeout(() => setRevokeArmed(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [revokeArmed]);
  return (
    <section className="ev-step flex flex-1 flex-col gap-4">
      {/* 받을 사진이 있으면 그 목록이 이 화면의 주인공이다. */}
      {hasResults ? null : <FrameShowcase frames={frames} />}
      <div className="ev-readable flex flex-col gap-2">
        <EventTitle>{event.name}</EventTitle>
        <p className="break-keep text-[16px] leading-relaxed text-(--ev-muted)">{event.captureOpen ? welcome : closed}</p>
      </div>
      {hasResults ? (
        <div className="flex flex-col gap-2.5">
          <h2 className="ev-scrim self-start text-[16px] font-bold">이 행사에서 만든 사진</h2>
          <ul className="flex flex-col gap-2.5">
            {results.map((job, index) => {
              // 기한이 지난 사진은 받을 수 없다. 누르면 실패할 버튼을 두지 않고 지났다고 말한다.
              const expired = job.status === "DONE" && Boolean(job.expiresAt) && new Date(job.expiresAt!).getTime() <= openedAt;
              return (
              <li key={job.jobId} className="flex flex-col gap-1 rounded-2xl border border-(--ev-border) bg-(--ev-card) p-3">
                <span className="flex items-center gap-3">
                {job.thumbnailUrl ? (
                  // 짧은 서명 URL 이라 next/image 로 보내지 않는다. Referer 도 보내지 않는다.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={job.thumbnailUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-14 shrink-0 rounded-lg bg-(--ev-bg) object-cover" />
                ) : (
                  // 아직 사진이 없어도 자리는 잡아 둔다. 완성되면 글이 옆으로 밀리지 않는다.
                  <span aria-hidden className="size-14 shrink-0 rounded-lg bg-(--ev-bg)" />
                )}
                <span className="min-w-0 flex-1 text-[14px] font-semibold">
                  {index + 1}번째 사진 · {expired ? "받을 수 있는 기간이 지났어요" : job.status === "DONE" ? "완성" : job.status === "PENDING" ? "만드는 중" : "실패"}
                  {/* 실패 코드가 있으면 무엇을 하면 되는지 말해 준다(원본 없음 → 다시 찍기 등). */}
                  {job.status === "FAILED" && composeFailureCopy(job.failureCode) ? (
                    <span className="block text-[12px] font-normal text-(--ev-muted)">{composeFailureCopy(job.failureCode)?.message}</span>
                  ) : null}
                </span>
                {expired ? null : job.status === "DONE" ? (
                  <span className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => onDownload(job.jobId)} className="h-11 rounded-full bg-(--ev-accent) px-4 text-[13px] font-bold text-(--ev-accent-contrast)">
                      저장
                    </button>
                    <button type="button" onClick={() => onShare(job.jobId)} className="h-11 rounded-full border border-(--ev-border) px-4 text-[13px] font-bold">
                      보기
                    </button>
                  </span>
                ) : job.status === "PENDING" ? (
                  <button type="button" onClick={onRefresh} className="h-11 shrink-0 rounded-full border border-(--ev-border) px-4 text-[13px] font-bold">
                    다시 확인
                  </button>
                ) : null}
                </span>
                {job.status === "DONE" && !expired ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (revokeArmed !== job.jobId) {
                        setRevokeArmed(job.jobId);
                        return;
                      }
                      setRevokeArmed(null);
                      onRevoke(job.jobId);
                    }}
                    onBlur={() => setRevokeArmed((armed) => (armed === job.jobId ? null : armed))}
                    className="flex min-h-11 items-center self-end px-1 text-[12px] font-semibold text-(--ev-muted) underline underline-offset-4"
                  >
                    {revokeArmed === job.jobId ? "한 번 더 누르면 링크를 끊어요" : "보낸 링크 끊기"}
                  </button>
                ) : null}
              </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {optionalItems.length > 0 ? (
        <details className="ev-scrim text-[13px] text-(--ev-muted)">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4">선택 동의 철회</summary>
          <ul className="flex flex-col gap-2 pb-2">
            {optionalItems.map((item) => (
              <li key={item.code} className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-keep">{item.title}</span>
                <button type="button" onClick={() => onWithdraw(item)} className="h-11 shrink-0 rounded-full border border-(--ev-border) px-4 font-bold">
                  철회
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {event.captureOpen ? (
        <EventActionBar>
          <EventButton onClick={onStart}>사진 찍기</EventButton>
        </EventActionBar>
      ) : (
        <div className="pb-[max(1rem,env(safe-area-inset-bottom))]" />
      )}
    </section>
  );
}

const LAYOUT_LABEL: Record<LayoutType, string> = {
  CLASSIC: "세로 4컷",
  WIDE: "가로 4컷",
  GRID: "네모 4컷",
  POLAROID: "즉석사진 4컷",
};

/** 같은 레이아웃이 여럿이면 번호를 붙여 구별한다 — 화면의 이름이자 스크린리더가 읽는 이름이다. */
function frameLabels(frames: EventFrameRef[]) {
  const total = new Map<LayoutType, number>();
  frames.forEach((frame) => total.set(frame.layoutType, (total.get(frame.layoutType) ?? 0) + 1));
  const seen = new Map<LayoutType, number>();
  return frames.map((frame) => {
    const nth = (seen.get(frame.layoutType) ?? 0) + 1;
    seen.set(frame.layoutType, nth);
    const label = LAYOUT_LABEL[frame.layoutType];
    return (total.get(frame.layoutType) ?? 0) > 1 ? `${label} ${nth}` : label;
  });
}

export function FrameStep({
  frames,
  selected,
  onSelect,
  onNext,
  variant = "phone",
}: {
  frames: EventFrameRef[];
  selected: EventFrameRef | null;
  onSelect: (frame: EventFrameRef) => void;
  onNext: () => void;
  variant?: "phone" | "booth";
}) {
  const labels = frameLabels(frames);
  const booth = variant === "booth";
  return (
    <section className="ev-step flex flex-1 flex-col gap-4">
      <h2 className={`ev-readable font-extrabold tracking-[-0.01em] ${booth ? "text-[clamp(1.5rem,4vmin,2.5rem)]" : "text-[18px]"}`}>프레임을 골라 주세요</h2>
      <div className={booth ? "grid flex-1 grid-cols-2 gap-4 landscape:grid-cols-4" : "grid grid-cols-2 gap-3"}>
        {frames.map((frame, index) => {
          const isSelected = selected?.frameVersionId === frame.frameVersionId;
          return (
            <button
              key={frame.frameVersionId}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(frame)}
              className="relative flex touch-manipulation flex-col items-center gap-2 rounded-2xl border-2 border-(--ev-border) bg-(--ev-card) p-3 transition-colors duration-150 aria-pressed:border-(--ev-accent)"
            >
              {frame.previewUrl ? (
                <span className={`flex w-full items-center justify-center [container-type:size] ${booth ? "h-[clamp(14rem,44vmin,30rem)]" : "h-[clamp(11rem,30svh,16rem)]"}`}>
                  <FrameWithPhotos frame={frame} photos={DEMO_PHOTOS} style={frameFitStyle(frame.layoutType)} />
                </span>
              ) : (
                <span aria-hidden className={`w-full rounded-lg bg-(--ev-bg) ${booth ? "h-[clamp(14rem,44vmin,30rem)]" : "h-[clamp(11rem,30svh,16rem)]"}`} />
              )}
              <span className={`font-bold ${booth ? "text-[clamp(1rem,2.4vmin,1.375rem)]" : "text-[14px]"}`}>{labels[index]}</span>
              {isSelected ? (
                <span aria-hidden className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-(--ev-accent) text-(--ev-accent-contrast)">
                  <Check className="size-4" strokeWidth={3} />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <EventActionBar>
        <p className={`text-center text-(--ev-muted) ${booth ? "text-[clamp(0.875rem,1.8vmin,1.125rem)]" : "text-[12px]"}`}>칸 안의 사진은 예시예요.</p>
        <EventButton size={booth ? "booth" : "lg"} disabled={!selected} onClick={onNext}>
          이 프레임으로 찍기
        </EventButton>
      </EventActionBar>
    </section>
  );
}

/**
 * 카메라를 못 쓸 때. 갤러리로 우회시키지 않는다(R5 — 촬영 전용). 할 수 있는 일을 버튼으로 준다: 다시 시도,
 * 인앱 브라우저면 밖으로 나가기, 주소 복사, 앞 단계로.
 */
export function CameraProblem({
  state,
  booth,
  onRetry,
  onLeave,
  leaveLabel,
}: {
  state: "denied" | "unsupported" | "error";
  booth: boolean;
  onRetry: () => void;
  onLeave?: () => void;
  leaveLabel?: string;
}) {
  const [copied, setCopied] = useState<boolean | null>(null);
  // 부스는 공용 기기다. 다른 브라우저로 나가거나 주소를 복사할 사람은 손님이 아니라 담당자다.
  const inApp = !booth && typeof navigator !== "undefined" ? detectInAppBrowser() : null;
  const copyLink = async () => {
    try {
      await copyText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <section className="ev-step flex flex-1 flex-col justify-center gap-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <p role="alert" className="ev-readable break-keep text-[18px] font-bold leading-relaxed">
        <Sentences text={state === "denied"
          ? "카메라를 쓸 수 있게 허용해 주세요. 브라우저 설정에서 이 사이트의 카메라 권한을 켠 뒤 다시 시도해 주세요."
          : state === "unsupported"
            ? "이 브라우저에서는 카메라를 쓸 수 없어요. Safari나 Chrome에서 이 링크를 열어 주세요."
            : "카메라를 켜지 못했어요. 다른 앱이 카메라를 쓰고 있다면 닫은 뒤 다시 시도해 주세요."} />
      </p>
      {state === "denied" ? (
        <ul className="ev-readable flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-relaxed text-(--ev-muted)">
          <li>아이폰: 설정 앱의 Safari에서 카메라를 「허용」으로 바꿔요.</li>
          <li>안드로이드: 주소창 왼쪽 아이콘을 눌러 권한에서 카메라를 켜요.</li>
          <li>도움이 필요하면 현장 담당자에게 알려 주세요.</li>
        </ul>
      ) : null}
      <EventButton size={booth ? "booth" : "lg"} onClick={onRetry}>
        다시 시도
      </EventButton>
      {inApp ? (
        <EventButton
          tone="quiet"
          size="md"
          onClick={() => {
            if (!openInExternalBrowser(window.location.href)) void copyLink();
          }}
        >
          다른 브라우저로 열기
        </EventButton>
      ) : null}
      {booth ? null : (
        <EventButton tone="quiet" size="md" onClick={() => void copyLink()}>
          {copied ? "링크를 복사했어요. Safari나 Chrome에 붙여 넣어 주세요" : "링크 복사"}
        </EventButton>
      )}
      {copied === false ? <p role="alert" className="ev-scrim text-[14px] font-semibold text-(--ev-danger)"><Sentences text="복사하지 못했어요. 주소창의 주소를 길게 눌러 복사해 주세요." /></p> : null}
      {onLeave ? (
        <EventButton tone="quiet" size="md" onClick={onLeave}>
          {leaveLabel ?? "뒤로"}
        </EventButton>
      ) : null}
    </section>
  );
}

/**
 * 행사 촬영 화면. 개인 촬영과 **같은 화면, 같은 훅**이다(components/capture — 2026-11-30 「둘을 완벽하게 동일한걸로 해」).
 * 다른 것은 찍은 사진을 담는 곳과 다 찍은 뒤 가는 곳(고르기)뿐이다. 고르기로 넘어가면 이 컴포넌트가 빠지면서 카메라를 끈다.
 */
function EventCapture({
  slot,
  shotCount,
  onShot,
  onReset,
  onComplete,
  onCameraProblem,
  size,
  leave,
}: {
  slot: CaptureSlot;
  shotCount: number;
  onShot: (photo: string) => void;
  onReset: () => void;
  onComplete: () => void;
  onCameraProblem: (problem: CameraProblemKind) => void;
  size: "phone" | "booth";
  leave: { label: string; onClick: () => void } | null;
}) {
  const setNotice = useGuestTrialStore((state) => state.setNotice);
  const flow = useShootingCamera({ slot, shotCount, onShot, onReset, onComplete, notify: setNotice, onCameraProblem });
  return <CaptureScreen flow={flow} slot={slot} size={size} embedded leave={leave} />;
}

const emptySelection = (): (number | null)[] => Array(SHOT_COUNT).fill(null);

/**
 * 촬영 8장 → 4장 고르기 → 전송(업로드·검증·합성 접수).
 *
 * 촬영과 고르기는 개인 촬영과 같다(2026-11-30). 예전에는 4장만 찍고, 간격이 3초로 고정이었고(부스 첫 장 5초),
 * 「잠깐 멈추기」와 칸 하나만 다시 찍기가 있었다 — 개인 촬영 어디에도 없는 것들이라 걷었다. 다시 찍는 길은
 * 개인 고르기와 같이 「다시 찍기」(처음부터) 하나다.
 *
 * 회차는 촬영 화면에 들어올 때 서버가 연다. 같은 회차의 재전송은 같은 멱등키를 쓰고, 이미 올린
 * 칸은 다시 올리지 않는다. 고른 사진이 바뀐 칸만 새로 올린다. 회차가 끝났으면(PART-003) 새 회차를 열어
 * 처음부터 다시 올린다 — 이전 회차의 입력을 새 회차에 이어 붙이지 않는다.
 */
export function CaptureAndSend({
  event,
  token,
  frame,
  sending,
  onProgress,
  onDone,
  onRunOpened,
  onSessionEnded,
  onUnavailable,
  onConsentRequired,
  onFrameRejected,
  onLeave,
  leaveLabel,
  variant = "phone",
}: {
  event: PublicEvent;
  token: string;
  frame: EventFrameRef;
  sending: string | null;
  onProgress: (progress: string | null) => void;
  /** 접수가 끝났다. 부스는 회차를 닫으려고 회차 정보도 받는다. 고른 네 장은 합성을 기다리는 화면이 쓴다. */
  onDone: (resultToken: string, run: CaptureRun, photos: Blob[]) => void;
  /**
   * 서버가 회차를 열었다. 부스는 손님이 전송 전에 떠나도(유휴 종료) 이 회차를 닫아야 한다 — 접수가 끝난 뒤에야
   * 회차를 알면, 그 전에 끝난 손님의 회차와 참가자 세션이 서버에 열린 채 남는다(Codex 리뷰 #523).
   */
  onRunOpened?: (run: CaptureRun, token: string) => void;
  onSessionEnded: () => void;
  onUnavailable: (cause: unknown) => void;
  /** 서버가 새 필수 동의를 요구한다(PART-002 — 촬영 중 재게시). 찍던 것을 멈추고 동의부터 받는다. */
  onConsentRequired?: () => void;
  /** 고른 프레임이 게시본에서 빠졌다(PART-004 — 촬영 중 재게시). */
  onFrameRejected?: () => void;
  /** 촬영을 그만두고 앞 단계로. 찍은 사진이 있으면 한 번 더 눌러야 나간다(실수로 사진을 잃지 않게). */
  onLeave?: () => void;
  leaveLabel?: string;
  /** 부스는 멀리서 보고 크게 누른다. 동작은 같고 크기만 다르다. */
  variant?: "phone" | "booth";
}) {
  // 찍은 8장(JPEG data URL). 메모리에만 둔다.
  const [photos, setPhotos] = useState<string[]>([]);
  // 칸마다 고른 사진 번호. 개인 고르기와 같은 규칙이다(lib/selection).
  const [selected, setSelected] = useState<(number | null)[]>(emptySelection);
  const [choosing, setChoosing] = useState(false);
  const [cameraProblem, setCameraProblem] = useState<CameraProblemKind | null>(null);
  const [leaveArmed, setLeaveArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<CaptureRun | null>(null);
  // 올린 사진: 「칸:사진 번호」 → 서버 에셋. 같은 칸에 같은 사진이면 다시 올리지 않는다.
  const uploadedRef = useRef(new Map<string, string>());
  /*
    이 회차에서 보낸 접수들. 같은 내용이면 같은 멱등키로 보낸다 — 같은 키로 사진이나 자유 문구(D06)가 다르면 서버가 409
    MEDIA-001 이다. 답을 못 받은 접수를 다시 물을 때도 여기서 찾는다(PART-009).
  */
  const submissionsRef = useRef<{ sentKey: string; input: Parameters<typeof submitEventCompose>[2]; files: File[] }[]>([]);
  const [freeText, setFreeText] = useState<FreeTextValue>(() => ({ text: "", styleId: event.freeText?.styles[0]?.id ?? "" }));
  // 문구 미리보기는 회차에 고정된 행사 설정으로 그린다 — 회차가 바뀌면(PART-003 뒤 새 회차) 다시 그린다.
  const [captureRunId, setCaptureRunId] = useState<string | null>(null);

  const onRunOpenedRef = useRef(onRunOpened);
  useEffect(() => {
    onRunOpenedRef.current = onRunOpened;
  }, [onRunOpened]);

  /*
    진행 중인 회차 열기를 같이 쓴다(Codex 리뷰 #623). 화면에 들어오며 연 요청의 답이 오기 전에 셔터로 빨리 다 찍고 보내면
    전송도 회차를 열어, 두 답이 회차와 올린 칸 기록을 서로 덮어썼다.
  */
  const openingRef = useRef<Promise<void> | null>(null);
  const openRun = useCallback(() => {
    if (openingRef.current) return openingRef.current;
    const opening = (async () => {
      const run = await startCaptureRun(token, event.eventId);
      runRef.current = run;
      setCaptureRunId(run.captureRunId);
      uploadedRef.current = new Map();
      submissionsRef.current = [];
      // 요청한 손님의 자격도 함께 넘긴다 — 늦게 끝난 앞 손님의 회차가 다음 손님에게 붙지 않게(부스).
      onRunOpenedRef.current?.(run, token);
    })().finally(() => {
      openingRef.current = null;
    });
    openingRef.current = opening;
    return opening;
  }, [token, event.eventId]);

  /*
    부모가 넘기는 콜백은 렌더마다 새로 만들어진다. 그걸 시작 이펙트의 의존성에 넣으면 전송 진행
    표시가 바뀔 때마다 이펙트가 다시 돌아 회차를 새로 연다(올린 칸 기록이 지워진다). 그래서 시작은
    화면에 들어올 때 한 번만 하고, 콜백은 최신 값을 ref 로 읽는다.
  */
  const notify = useGuestTrialStore((state) => state.setNotice);
  const handlersRef = useRef({ onSessionEnded, onUnavailable, onConsentRequired, openRun, notify });
  useEffect(() => {
    handlersRef.current = { onSessionEnded, onUnavailable, onConsentRequired, openRun, notify };
  }, [onSessionEnded, onUnavailable, onConsentRequired, openRun, notify]);

  useEffect(() => {
    // 화면을 떠난 뒤에 온 실패로 다음 화면(부스는 다음 손님)을 움직이지 않는다.
    let left = false;
    void handlersRef.current.openRun().catch((cause) => {
      if (left) return;
      const { status, code } = getApiErrorDetails(cause);
      if (status === 401) handlersRef.current.onSessionEnded();
      else if (code === "PART-002" && handlersRef.current.onConsentRequired) handlersRef.current.onConsentRequired();
      // 찍기 전에 막는다(접수에서도 다시 본다).
      else if (isCaptureClosed(code)) handlersRef.current.onUnavailable(cause);
      // 촬영 화면은 행사 화면을 덮는다. 오류는 개인 촬영과 같은 안내 창으로 알리고, 보낼 때 회차를 다시 연다.
      else
        handlersRef.current.notify({
          actions: [{ id: "dismiss", label: "닫기", variant: "secondary" }],
          message: participantErrorMessage(cause, "잠시 후 다시 시도해 주세요."),
          title: "촬영을 시작하지 못했어요",
        });
    });
    return () => {
      left = true;
    };
  }, []);

  const hasShots = photos.length > 0;
  // 찍은 사진은 메모리에만 있다. 보내기 전에 탭을 닫거나 새로고침하면 사라지니 묻는다.
  useUnsavedWorkGuard(hasShots);

  const addPhoto = useCallback((photo: string) => setPhotos((prev) => [...prev, photo]), []);
  const resetPhotos = useCallback(() => {
    setPhotos([]);
    setSelected(emptySelection());
    // 올린 칸 기록도 버린다 — 「칸:사진 번호」 열쇠라, 다시 찍은 새 사진이 같은 번호면 예전 사진의 에셋이 그대로 쓰였다(Codex 리뷰 #623).
    uploadedRef.current = new Map();
  }, []);
  const finishShooting = useCallback(() => setChoosing(true), []);

  // 「다시 찍기」 — 개인 고르기와 같이 처음부터다. 찍은 사진과 고른 칸을 비우고 촬영으로 돌아간다.
  const retakeAll = () => {
    setError(null);
    resetPhotos();
    setChoosing(false);
  };

  const selectedPhotos = selected.map((index) => (index == null ? null : (photos[index] ?? null)));

  // 전송 중에 화면을 떠났으면 남은 칸을 올리지 않고, 떠난 뒤의 응답으로 다음 화면을 움직이지 않는다.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 진행 표시(sending)는 다음 렌더에야 버튼을 잠근다. 빨리 두 번 누르면 같은 사진이 두 번 올라가 두 장이 만들어졌다.
  const sendingRef = useRef(false);
  const send = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      await sendOnce();
    } finally {
      sendingRef.current = false;
    }
  };

  /**
   * 접수한다. 회차 하나에 결과는 하나라, 먼저 보낸 접수가 답만 못 온 채 서버에 닿아 있으면 새로 고른 사진은 거절된다
   * (PART-009). 그때는 먼저 보낸 접수를 같은 키로 다시 물어 그 결과로 간다 — 부스 손님은 이 길이 아니면 QR 을 못 받는다.
   */
  const submitOrResume = async (submission: (typeof submissionsRef.current)[number]) => {
    try {
      const { resultToken } = await submitEventCompose(token, event.eventId, submission.input);
      return { resultToken, files: submission.files };
    } catch (cause) {
      if (getApiErrorDetails(cause).code !== "PART-009") throw cause;
      let blocked: unknown = null;
      for (const earlier of submissionsRef.current) {
        if (earlier === submission) continue;
        try {
          const { resultToken } = await submitEventCompose(token, event.eventId, earlier.input);
          return { resultToken, files: earlier.files };
        } catch (earlierCause) {
          // 서버가 거절한 것은 받아들여진 접수가 아니다. 다음 것을 묻는다. 다만 자격이 끝났거나(401) 지금 답할 수 없다는
          // 것(429·5xx·무응답)은 거절이 아니라서 그대로 알린다.
          const { status, code } = getApiErrorDetails(earlierCause);
          if (!status || status === 401 || status === 429 || status >= 500) throw earlierCause;
          // 그사이 회차가 끝났거나(PART-003) 동의·프레임·행사가 바뀌었으면, 남은 접수까지 묻고 나서 그 이유를 알린다.
          if (code === "PART-002" || code === "PART-003" || code === "PART-004" || isCaptureClosed(code)) blocked ??= earlierCause;
        }
      }
      throw blocked ?? cause;
    }
  };

  const sendOnce = async (retriedForNewRun = false): Promise<void> => {
    setError(null);
    const chosen = selected.map((index) => (index == null ? null : (photos[index] ?? null)));
    if (chosen.some((photo) => photo === null)) return;
    const files = (chosen as string[]).map((photo, slot) => dataUrlToFile(photo, `shot-${slot + 1}.jpg`));
    try {
      onProgress(`사진 올리는 중 (1/${SHOT_COUNT})`);
      if (!runRef.current) await openRun();
      const run = runRef.current!;
      // 이 회차의 기록이다. 새 회차가 열리면 ref 의 것이 바뀌므로 여기서 잡아 둔다.
      const uploaded = uploadedRef.current;
      const keyOf = (slot: number) => `${slot}:${selected[slot]}`;
      const waiting = files.map((_, slot) => slot).filter((slot) => !uploaded.has(keyOf(slot)));
      let done = SHOT_COUNT - waiting.length;
      let failed = false;
      const uploadNext = async () => {
        while (waiting.length > 0 && !failed && aliveRef.current) {
          const slot = waiting.shift()!;
          try {
            const assetId = await uploadCaptureInput({
              token,
              eventId: event.eventId,
              captureRunId: run.captureRunId,
              slotIndex: slot,
              photo: files[slot],
            });
            uploaded.set(keyOf(slot), assetId);
          } catch (cause) {
            failed = true;
            throw cause;
          }
          done += 1;
          if (aliveRef.current && !failed && done < SHOT_COUNT) onProgress(`사진 올리는 중 (${done + 1}/${SHOT_COUNT})`);
        }
      };
      // 두 장씩 올린다. 서버의 사진 검증이 한꺼번에 둘까지라 넷을 같이 보내면 검증 대기로 되돌아온다.
      // 하나가 실패해도 올리던 다른 장은 끝까지 기다린다 — 다시 보낼 때 그 장은 건너뛴다.
      const results = await Promise.allSettled([uploadNext(), uploadNext()]);
      if (!aliveRef.current) return;
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      const sources = files.map((_, slot) => uploaded.get(keyOf(slot))!);
      onProgress("사진을 만드는 중");
      // 비워 두면 싣지 않는다 — 서버는 프레임 그대로 만든다(공백만 보내면 PART-008 EMPTY). 서버와 같은 규칙으로 정리해 보낸다.
      const freeTextToSend = normalizeFreeText(freeText.text);
      const sentFreeText =
        event.freeText && freeTextToSend !== "" ? { text: freeTextToSend, styleId: freeText.styleId } : undefined;
      const sentKey = JSON.stringify({ sources, freeText: sentFreeText ?? null });
      let submission = submissionsRef.current.find((sent) => sent.sentKey === sentKey);
      if (!submission) {
        submission = {
          sentKey,
          files,
          input: {
            captureRunId: run.captureRunId,
            frameVersionId: frame.frameVersionId,
            sourceAssetIds: sources,
            idempotencyKey: crypto.randomUUID(),
            ...(sentFreeText ? { freeText: sentFreeText } : {}),
          },
        };
        submissionsRef.current.push(submission);
      }
      const accepted = await submitOrResume(submission);
      if (!aliveRef.current) return;
      onDone(accepted.resultToken, run, accepted.files);
    } catch (cause) {
      if (!aliveRef.current) return;
      const { status, code } = getApiErrorDetails(cause);
      if (code === "PART-003" && !retriedForNewRun) {
        // 회차가 끝났다(유효시간 초과 등). 새 회차를 열고 같은 사진을 처음부터 올린다.
        runRef.current = null;
        return sendOnce(true);
      }
      onProgress(null);
      if (status === 401) return onSessionEnded();
      if (code === "PART-002" && onConsentRequired) return onConsentRequired();
      if (code === "PART-004" && onFrameRejected) return onFrameRejected();
      if (isCaptureClosed(code)) return onUnavailable(cause);
      setError(freeTextErrorMessage(cause) ?? participantErrorMessage(cause, "사진을 보내지 못했어요. 다시 시도해 주세요."));
    }
  };

  // 문구를 썼는데 글자 수·줄 수를 넘으면 보내지 않는다(빈 문구는 프레임 그대로라 괜찮다).
  const freeTextBlocked =
    Boolean(event.freeText) && freeText.text !== "" && localFreeTextProblem(freeText.text, event.freeText!) !== null;
  const booth = variant === "booth";
  const layoutFrameId = frameIdFromFrameType(frame.layoutType);
  const slot = FRAME_LAYOUTS[layoutFrameId].slots[0];

  // 한 번 눌러 둔 「나가기」는 잠시 뒤 풀린다.
  useEffect(() => {
    if (!leaveArmed) return;
    const timer = window.setTimeout(() => setLeaveArmed(false), 4_000);
    return () => window.clearTimeout(timer);
  }, [leaveArmed]);

  const leave = () => {
    if (hasShots && !leaveArmed) {
      setLeaveArmed(true);
      return;
    }
    onLeave?.();
  };
  const leaveText = leaveArmed ? "한 번 더 누르면 나가요" : (leaveLabel ?? "뒤로");

  // 카메라를 못 켰다. 인앱 브라우저에서 여는 참가자가 많아 행사 쪽 안내(다른 브라우저로 열기·링크 복사)를 띄운다.
  // 「다시 시도」는 촬영 화면을 새로 띄운다 — 권한이 풀렸으면 바로 켜지고, 아니면 「카메라 켜기」가 다시 묻는다.
  if (cameraProblem) {
    return (
      <CameraProblem
        state={cameraProblem}
        booth={booth}
        onRetry={() => setCameraProblem(null)}
        onLeave={onLeave ? leave : undefined}
        leaveLabel={leaveText}
      />
    );
  }

  if (!choosing) {
    return (
      <EventCapture
        slot={slot}
        shotCount={photos.length}
        onShot={addPhoto}
        onReset={resetPhotos}
        onComplete={finishShooting}
        onCameraProblem={setCameraProblem}
        size={variant}
        leave={onLeave ? { label: leaveText, onClick: leave } : null}
      />
    );
  }

  return (
    <section className="ev-step flex flex-1 flex-col gap-4">
      <div className="ev-scrim flex min-h-11 items-center gap-2">
        <button
          type="button"
          onClick={retakeAll}
          disabled={Boolean(sending)}
          className={`-ml-1 flex h-11 shrink-0 items-center gap-1 rounded-full pr-3 font-semibold text-(--ev-muted) disabled:opacity-50 ${booth ? "text-[clamp(1rem,2.2vmin,1.25rem)]" : "text-[14px]"}`}
        >
          <ChevronLeft aria-hidden className="size-5" />
          다시 찍기
        </button>
        <h2 className={`font-extrabold tracking-[-0.01em] ${booth ? "text-[clamp(1.5rem,4vmin,2.5rem)]" : "text-[18px]"}`}>사진 선택</h2>
      </div>
      {error ? (
        <p role="alert" className="ev-scrim text-[14px] font-semibold text-(--ev-danger)">
          <Sentences text={error} />
        </p>
      ) : null}
      {sending ? (
        // 화면에서는 아래 단추가 같은 말을 한다. 위에 줄을 끼우면 사진이 밀린다.
        <p role="status" className="sr-only">
          <Sentences text={sending} />
        </p>
      ) : null}
      {/* 보내는 동안 고른 칸을 바꾸면 올린 사진과 보낸 사진이 어긋난다 — 고르기를 잠근다(단추 disabled, 키보드도 막힌다). */}
      <div>
        <FrameSelectPanel
          locked={Boolean(sending)}
          frameId={layoutFrameId}
          images={photos}
          selectedIndexes={selected}
          maxSelect={SHOT_COUNT}
          stacked={!booth}
          emptyStateText="찍은 사진이 없어요. 다시 찍어 주세요."
          incompleteButtonLabel="4장을 골라 주세요"
          nextButtonLabel={sending ? <Busy>{sending}</Busy> : "이 사진으로 만들기"}
          nextDisabled={Boolean(sending) || freeTextBlocked}
          onToggleSelect={(index) => setSelected((prev) => toggleIndexInSlots(prev, index))}
          onNext={() => void send()}
          renderPreview={(media, className) => (
            <FrameWithPhotos frame={frame} photos={media.map((item) => item?.src ?? null)} className={`rounded-lg ${className}`} />
          )}
          renderExtraControls={
            event.freeText
              ? () => (
                  <FreeTextComposer
                    config={event.freeText!}
                    token={token}
                    eventId={event.eventId}
                    captureRunId={captureRunId}
                    frame={frame}
                    photos={selectedPhotos}
                    value={freeText}
                    onChange={setFreeText}
                    disabled={Boolean(sending)}
                    outputLogoUrl={event.theme?.branding?.outputLogo === "ORGANIZER_LOGO" ? safeAssetUrl(event.theme.logoUrl) : null}
                  />
                )
              : undefined
          }
        />
      </div>
      {/* 회선이 멈춰도 나갈 길이 있다. 찍은 사진을 잃으니 한 번 더 눌러야 나간다. */}
      {onLeave ? (
        <button type="button" onClick={leave} className="ev-scrim mx-auto flex min-h-11 items-center px-3 text-[14px] font-semibold text-(--ev-muted)">
          {leaveText}
        </button>
      ) : null}
    </section>
  );
}
