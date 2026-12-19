"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { completeSellerOnboardingAction } from "@/app/account/actions";
import {
  VERIFICATION_PHOTO_BUCKET,
  VERIFICATION_PHOTO_MAX_BYTES,
  buildVerificationPhotoPath,
} from "@/lib/seller-onboarding";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { FormAlert } from "./FormAlert";

type Phase = "intro" | "starting" | "camera" | "review" | "submitting" | "approved";

function cameraErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "Camera permission was not granted. Allow camera access for this site in your browser settings, then choose “Take verification photo” again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "No usable camera was found on this device. Use a phone, tablet or computer with a front-facing camera.";
    case "NotReadableError":
    case "TrackStartError":
      return "Your camera could not be started because it may be in use by another application. Close other camera apps and try again.";
    case "AbortError":
      return "Starting the camera was interrupted. Choose “Take verification photo” to try again.";
    default:
      return "The camera could not be opened on this device. Check your browser camera settings and try again.";
  }
}

function isConstraintError(error: unknown): boolean {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  return (
    name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError"
  );
}

function uploadErrorMessage(error: {
  message?: string;
  statusCode?: string | number;
}): string {
  const message = (error.message ?? "").toLowerCase();
  const status = String(error.statusCode ?? "");
  if (message.includes("bucket not found")) {
    return "Photo uploads are not available right now. Please try again later.";
  }
  if (
    message.includes("row-level security") ||
    message.includes("unauthorized") ||
    message.includes("not allowed") ||
    status === "403" ||
    status === "401"
  ) {
    return "Your account is not allowed to upload a verification photo right now. Check your account status and try again.";
  }
  if (message.includes("payload") || message.includes("too large")) {
    return "The photo is too large. Take the photo again and try."
  }
  return "The photo could not be uploaded. Check your connection and try again.";
}

export default function VerificationPhotoCapture({ userId }: { userId: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("intro");
  const [captureConsent, setCaptureConsent] = useState(false);
  const [submitConfirm, setSubmitConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedUrlRef = useRef<string | null>(null);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore pause errors on detached elements.
      }
      video.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
      if (capturedUrlRef.current) {
        URL.revokeObjectURL(capturedUrlRef.current);
        capturedUrlRef.current = null;
      }
    };
  }, [stopStream]);

  useEffect(() => {
    if (phase !== "camera") return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    const playResult = video.play();
    if (playResult && typeof playResult.catch === "function") {
      playResult.catch(() => undefined);
    }
  }, [phase]);

  async function openCamera() {
    setError(null);
    setPhase("starting");

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setPhase("intro");
      setError(
        "Live camera capture is not supported in this browser or on this device. Use an up-to-date browser on a phone, tablet or computer with a camera. A photo from your gallery cannot be used instead of a live photo."
      );
      return;
    }

    if (typeof window !== "undefined" && !window.isSecureContext) {
      setPhase("intro");
      setError(
        "Live camera capture needs a secure HTTPS connection. Open CTMarket over HTTPS and try again."
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "user" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (firstError) {
        if (isConstraintError(firstError)) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        } else {
          throw firstError;
        }
      }
      streamRef.current = stream;
      setPhase("camera");
    } catch (cameraError) {
      streamRef.current = null;
      setPhase("intro");
      setError(cameraErrorMessage(cameraError));
    }
  }

  function handleStartCamera() {
    if (!captureConsent) {
      setError(
        "Tick the consent checkbox before opening the camera to take your verification photo."
      );
      return;
    }
    void openCamera();
  }

  function handleCancelCamera() {
    stopStream();
    setError(null);
    setPhase("intro");
  }

  function handleCapture() {
    const video = videoRef.current;
    if (!video) return;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (!sourceWidth || !sourceHeight) {
      setError(
        "The camera preview is not ready yet. Wait a moment and capture again."
      );
      return;
    }

    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      setError(
        "This browser could not capture the camera image. Try another browser."
      );
      return;
    }
    context.drawImage(video, 0, 0, width, height);
    stopStream();

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setPhase("intro");
          setError(
            "The photo could not be captured. Choose “Take verification photo” to try again."
          );
          return;
        }
        if (blob.size > VERIFICATION_PHOTO_MAX_BYTES) {
          setPhase("intro");
          setError(
            "The photo is too large. Try again with a lower-resolution camera."
          );
          return;
        }
        if (capturedUrlRef.current) {
          URL.revokeObjectURL(capturedUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        capturedUrlRef.current = url;
        setCapturedBlob(blob);
        setCapturedUrl(url);
        setSubmitConfirm(false);
        setError(null);
        setPhase("review");
      },
      "image/jpeg",
      0.88
    );
  }

  function handleRetake() {
    if (capturedUrlRef.current) {
      URL.revokeObjectURL(capturedUrlRef.current);
      capturedUrlRef.current = null;
    }
    setCapturedBlob(null);
    setCapturedUrl(null);
    setSubmitConfirm(false);
    setError(null);
    if (!captureConsent) {
      setPhase("intro");
      return;
    }
    void openCamera();
  }

  async function handleSubmit() {
    if (!capturedBlob) {
      setError("Take your verification photo before submitting.");
      return;
    }
    if (!submitConfirm) {
      setError(
        "Confirm that this is a live photo of you, taken now, before submitting."
      );
      return;
    }
    setError(null);
    setPhase("submitting");

    const client = getSupabaseBrowserClient();
    if (!client) {
      setPhase("review");
      setError(
        "Photo uploads are not available right now. Please try again later."
      );
      return;
    }

    const path = buildVerificationPhotoPath(userId);
    let uploaded = false;
    try {
      const { error: uploadError } = await client.storage
        .from(VERIFICATION_PHOTO_BUCKET)
        .upload(path, capturedBlob, {
          contentType: "image/jpeg",
          upsert: false,
          cacheControl: "3600",
        });
      if (uploadError) {
        setPhase("review");
        setError(uploadErrorMessage(uploadError));
        return;
      }
      uploaded = true;

      const formData = new FormData();
      formData.set("photoPath", path);
      formData.set("consent", "true");
      const result = await completeSellerOnboardingAction(
        { status: "idle", message: "" },
        formData
      );

      if (result.status !== "success") {
        void client.storage
          .from(VERIFICATION_PHOTO_BUCKET)
          .remove([path])
          .catch(() => undefined);
        setPhase("review");
        setError(
          result.message ||
            "We could not complete your verification. Please try again."
        );
        return;
      }

      if (capturedUrlRef.current) {
        URL.revokeObjectURL(capturedUrlRef.current);
        capturedUrlRef.current = null;
      }
      setCapturedBlob(null);
      setCapturedUrl(null);
      setSuccessMessage(result.message);
      setPhase("approved");
      router.refresh();
    } catch {
      if (uploaded) {
        void client.storage
          .from(VERIFICATION_PHOTO_BUCKET)
          .remove([path])
          .catch(() => undefined);
      }
      setPhase("review");
      setError(
        "The photo could not be submitted. Check your connection and try again."
      );
    }
  }

  if (phase === "approved") {
    return (
      <div className="space-y-3">
        <FormAlert tone="success">
          {successMessage ??
            "Congratulations! Your seller account is approved and your eligible products are now available to buyers."}
        </FormAlert>
        <p className="text-sm text-muted">
          Your verification photo is stored privately. It is never shown on your
          public seller profile or product listings.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-gray-50 px-4 py-3 text-sm leading-relaxed text-foreground">
        <h3 className="font-semibold">Why we ask for a live photo</h3>
        <ul className="mt-2 space-y-1.5 text-muted">
          <li className="flex gap-2">
            <span className="text-primary-text">•</span>
            It confirms that a real seller is completing their seller profile for
            this account.
          </li>
          <li className="flex gap-2">
            <span className="text-primary-text">•</span>
            It is stored privately and is never shown on your public seller
            profile or product listings.
          </li>
          <li className="flex gap-2">
            <span className="text-primary-text">•</span>
            Only authorised CTMarket founders can view it, for seller review and
            suspicious-account investigations.
          </li>
          <li className="flex gap-2">
            <span className="text-primary-text">•</span>
            We only ask for camera permission after you choose to take the
            photo. You cannot upload a picture from your gallery instead of a
            live photo.
          </li>
        </ul>
      </div>

      {error ? (
        <div role="alert">
          <FormAlert tone="error">{error}</FormAlert>
        </div>
      ) : null}

      {phase === "intro" || phase === "starting" ? (
        <div className="space-y-3">
          <label
            htmlFor="capture-consent"
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-white p-3.5 text-base"
          >
            <input
              id="capture-consent"
              type="checkbox"
              checked={captureConsent}
              onChange={(event) => setCaptureConsent(event.target.checked)}
              disabled={phase === "starting"}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-border text-primary-text focus:ring-primary-dark"
            />
            <span>
              I agree that CTMarket may open my device camera to take a live
              photo of me and store it privately for seller verification.
            </span>
          </label>
          <button
            type="button"
            onClick={handleStartCamera}
            disabled={phase === "starting"}
            className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto"
          >
            {phase === "starting" ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Opening camera…
              </>
            ) : (
              "Take verification photo"
            )}
          </button>
        </div>
      ) : null}

      {phase === "camera" ? (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-lg border border-border bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              aria-label="Live camera preview"
              style={{ transform: "scaleX(-1)" }}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
          <p className="text-sm text-muted">
            Live preview. Nothing is saved until you take, review and confirm
            the photo. The camera stops when you take the photo or cancel.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleCapture}
              className="inline-flex min-h-13 items-center justify-center rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Take photo
            </button>
            <button
              type="button"
              onClick={handleCancelCamera}
              className="inline-flex min-h-13 items-center justify-center rounded-xl border border-border bg-white px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {phase === "review" || phase === "submitting" ? (
        <div className="space-y-3">
          {capturedUrl ? (
            <div className="mx-auto max-w-sm overflow-hidden rounded-lg border border-border bg-black">
              <img
                src={capturedUrl}
                alt="Captured live verification photo preview"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>
          ) : null}
          <p className="text-sm text-muted">
            Review your live photo. Nothing has been saved yet. Retake it if
            your face is unclear or not well lit.
          </p>
          <label
            htmlFor="submit-confirm"
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-white p-3.5 text-base"
          >
            <input
              id="submit-confirm"
              type="checkbox"
              checked={submitConfirm}
              onChange={(event) => setSubmitConfirm(event.target.checked)}
              disabled={phase === "submitting"}
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-border text-primary-text focus:ring-primary-dark"
            />
            <span>
              I confirm this is a live photo of me, taken now with my device
              camera, and I agree that CTMarket may store it privately for seller
              verification.
            </span>
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={phase === "submitting"}
              className="inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
            >
              {phase === "submitting" ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  Submitting…
                </>
              ) : (
                "Submit verification photo"
              )}
            </button>
            <button
              type="button"
              onClick={handleRetake}
              disabled={phase === "submitting"}
              className="inline-flex min-h-13 items-center justify-center rounded-xl border border-border bg-white px-5 py-3 text-base font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              Retake photo
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
