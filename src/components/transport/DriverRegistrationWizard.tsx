"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FormAlert } from "@/components/account/FormAlert";
import CategoryIcon from "@/components/transport/CategoryIcon";
import MapCamera from "@/components/transport/map/MapCamera";
import MapShell from "@/components/transport/map/MapShell";
import VehicleMarker from "@/components/transport/map/VehicleMarker";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { isValidCoordinate } from "@/lib/transport/geo";
import { normalizePhoneToE164, formatPhoneForDisplay } from "@/lib/transport/phone";
import {
  DRIVER_DOCUMENT_MAX_BYTES,
  DRIVER_DOCUMENTS_BUCKET,
  buildDriverDocumentPath,
} from "@/lib/transport/storage";
import type { DistrictOption, TransportCategory } from "@/lib/transport/types";

type Fix = {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  recorded_at: string;
};

type FacePhase = "intro" | "starting" | "camera" | "review";
type LocState = "idle" | "locating" | "ready" | "error";

const STEPS = [
  "Personal details",
  "Vehicle",
  "Face photograph",
  "Location access",
  "Review & submit",
];

function cameraErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "Camera permission was not granted. Allow camera access for this site in your browser settings, then try again.";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "No usable camera was found on this device. Use a phone, tablet or computer with a front-facing camera.";
    case "NotReadableError":
    case "TrackStartError":
      return "Your camera could not be started because it may be in use by another application. Close other camera apps and try again.";
    case "AbortError":
      return "Starting the camera was interrupted. Choose “Take live face photograph” to try again.";
    default:
      return "The camera could not be opened on this device. Check your browser camera settings and try again.";
  }
}

function isConstraintError(error: unknown): boolean {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  return name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError";
}

function geoErrorMessage(error: GeolocationPositionError): string {
  if (error.code === 1) {
    return "Location permission was denied. Allow location access for this site in your browser settings, then try again.";
  }
  if (error.code === 2) {
    return "Your current location is not available. Move to an open area with a clear view of the sky and try again.";
  }
  if (error.code === 3) {
    return "Getting your GPS location took too long. Move to an open area and try again.";
  }
  return "Your current location could not be detected. Check that GPS is switched on and try again.";
}

function uploadErrorMessage(error: { message?: string; statusCode?: string | number }): string {
  const message = (error.message ?? "").toLowerCase();
  const status = String(error.statusCode ?? "");
  if (message.includes("bucket not found")) {
    return "Private document storage needs the latest transport migration. Apply supabase/migrations/20261219120000_transport.sql first.";
  }
  if (
    message.includes("row-level security") ||
    message.includes("unauthorized") ||
    message.includes("not allowed") ||
    status === "403" ||
    status === "401"
  ) {
    return "Your account is not allowed to upload driver photographs right now. Check your account status and try again.";
  }
  if (message.includes("payload") || message.includes("too large")) {
    return "The photograph is too large. Choose a smaller photograph and try again.";
  }
  return "The photograph could not be uploaded. Check your connection and try again.";
}

function formatCoordinate(value: number): string {
  return value.toFixed(6);
}

export default function DriverRegistrationWizard({
  userId,
  categories,
  districts,
  defaultFullName,
}: {
  userId: string;
  categories: TransportCategory[];
  districts: DistrictOption[];
  defaultFullName: string;
}) {
  const [step, setStep] = useState(0);
  const [stepError, setStepError] = useState<string | null>(null);

  const [fullName, setFullName] = useState(defaultFullName);
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [districtId, setDistrictId] = useState("");

  const [categoryId, setCategoryId] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [vehicleDescription, setVehicleDescription] = useState("");
  const [vehicleFile, setVehicleFile] = useState<File | null>(null);
  const [vehiclePreview, setVehiclePreview] = useState<string | null>(null);
  const [vehicleError, setVehicleError] = useState<string | null>(null);
  const vehiclePreviewRef = useRef<string | null>(null);

  const [facePhase, setFacePhase] = useState<FacePhase>("intro");
  const [faceConsent, setFaceConsent] = useState(false);
  const [faceConfirm, setFaceConfirm] = useState(false);
  const [faceBlob, setFaceBlob] = useState<Blob | null>(null);
  const [faceUrl, setFaceUrl] = useState<string | null>(null);
  const [faceError, setFaceError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const faceUrlRef = useRef<string | null>(null);

  const [locState, setLocState] = useState<LocState>("idle");
  const [fix, setFix] = useState<Fix | null>(null);
  const [locError, setLocError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [done, setDone] = useState<{ driver_id?: string; status?: string } | null>(null);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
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
      if (vehiclePreviewRef.current) {
        URL.revokeObjectURL(vehiclePreviewRef.current);
        vehiclePreviewRef.current = null;
      }
      if (faceUrlRef.current) {
        URL.revokeObjectURL(faceUrlRef.current);
        faceUrlRef.current = null;
      }
    };
  }, [stopStream]);

  useEffect(() => {
    if (facePhase !== "camera") return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    const playResult = video.play();
    if (playResult && typeof playResult.catch === "function") {
      playResult.catch(() => undefined);
    }
  }, [facePhase]);

  useEffect(() => {
    if (step === 2) return;
    stopStream();
  }, [step, stopStream]);

  const e164Phone = normalizePhoneToE164(phone);
  const selectedCategory = categories.find((item) => item.id === categoryId) ?? null;
  const selectedDistrict = districts.find((item) => item.id === districtId) ?? null;
  const normalizedReg = registrationNumber.replace(/\s+/g, "").toUpperCase();

  const back = () => {
    setStepError(null);
    setSubmitError(null);
    setStep((current) => Math.max(0, current - 1));
  };

  const nextFromPersonal = () => {
    setStepError(null);
    if (fullName.trim().length < 2) {
      setStepError("Enter your full name.");
      return;
    }
    if (!e164Phone) {
      setStepError(
        "Enter a valid WhatsApp number, for example 076 123 456 or +232 76 123 456."
      );
      return;
    }
    if (address.trim().length < 3) {
      setStepError("Enter your residential address.");
      return;
    }
    if (!districtId) {
      setStepError("Choose your district.");
      return;
    }
    setStep(1);
  };

  const nextFromVehicle = () => {
    setStepError(null);
    if (!categoryId) {
      setStepError("Choose your vehicle category.");
      return;
    }
    if (!/^[A-Z0-9][A-Z0-9/-]{1,23}$/.test(normalizedReg)) {
      setStepError("Enter a valid vehicle registration number, for example SL 1234.");
      return;
    }
    if (!vehicleFile) {
      setStepError("Upload a clear photograph of your vehicle.");
      return;
    }
    setStep(2);
  };

  const nextFromFace = () => {
    setStepError(null);
    if (!faceBlob) {
      setStepError("Take your live face photograph before continuing.");
      return;
    }
    if (!faceConfirm) {
      setStepError(
        "Confirm that this is a live photograph of you, taken now with your device camera."
      );
      return;
    }
    setStep(3);
  };

  const nextFromLocation = () => {
    setStepError(null);
    if (!fix) {
      setStepError("Run the location test and allow location access before continuing.");
      return;
    }
    setStep(4);
  };

  const handleVehicleFile = (file: File | null) => {
    setVehicleError(null);
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setVehicleError("Choose a JPG, PNG or WebP photograph of your vehicle.");
      return;
    }
    if (file.size > DRIVER_DOCUMENT_MAX_BYTES) {
      setVehicleError("The vehicle photograph must be 5 MB or smaller.");
      return;
    }
    if (vehiclePreviewRef.current) URL.revokeObjectURL(vehiclePreviewRef.current);
    const url = URL.createObjectURL(file);
    vehiclePreviewRef.current = url;
    setVehicleFile(file);
    setVehiclePreview(url);
  };

  const openCamera = async () => {
    setFaceError(null);
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setFaceError(
        "Live camera capture is not supported in this browser or on this device. Use an up-to-date browser on a phone, tablet or computer with a camera. Uploaded photos cannot be used in place of a live face photograph."
      );
      return;
    }
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setFaceError(
        "Live camera capture needs a secure HTTPS connection. Open CITYMarket over HTTPS and try again."
      );
      return;
    }
    setFacePhase("starting");
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (firstError) {
        if (isConstraintError(firstError)) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw firstError;
        }
      }
      streamRef.current = stream;
      setFacePhase("camera");
    } catch (cameraError) {
      streamRef.current = null;
      setFacePhase("intro");
      setFaceError(cameraErrorMessage(cameraError));
    }
  };

  const handleStartCamera = () => {
    if (!faceConsent) {
      setFaceError(
        "Tick the consent checkbox before opening the camera to take your live face photograph."
      );
      return;
    }
    void openCamera();
  };

  const handleCancelCamera = () => {
    stopStream();
    setFaceError(null);
    setFacePhase("intro");
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video) return;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (!sourceWidth || !sourceHeight) {
      setFaceError("The camera preview is not ready yet. Wait a moment and capture again.");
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
      setFaceError("This browser could not capture the camera image. Try another browser.");
      return;
    }
    context.drawImage(video, 0, 0, width, height);
    stopStream();
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setFacePhase("intro");
          setFaceError("The photograph could not be captured. Choose “Take live face photograph” to try again.");
          return;
        }
        if (blob.size > DRIVER_DOCUMENT_MAX_BYTES) {
          setFacePhase("intro");
          setFaceError("The captured photograph is too large. Try again with a lower-resolution camera.");
          return;
        }
        if (faceUrlRef.current) URL.revokeObjectURL(faceUrlRef.current);
        const url = URL.createObjectURL(blob);
        faceUrlRef.current = url;
        setFaceBlob(blob);
        setFaceUrl(url);
        setFaceConfirm(false);
        setFaceError(null);
        setFacePhase("review");
      },
      "image/jpeg",
      0.88
    );
  };

  const handleRetake = () => {
    if (faceUrlRef.current) {
      URL.revokeObjectURL(faceUrlRef.current);
      faceUrlRef.current = null;
    }
    setFaceBlob(null);
    setFaceUrl(null);
    setFaceConfirm(false);
    setFaceError(null);
    if (!faceConsent) {
      setFacePhase("intro");
      return;
    }
    void openCamera();
  };

  const runLocationTest = () => {
    setLocError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocState("error");
      setLocError(
        "Location is not supported in this browser. Use an up-to-date browser on a phone with GPS."
      );
      return;
    }
    setLocState("locating");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        if (!isValidCoordinate(latitude, longitude)) {
          setLocState("error");
          setLocError("The device returned an invalid GPS position. Move to an open area and try again.");
          return;
        }
        const accuracy = Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null;
        const timestamp = Number.isFinite(position.timestamp) && position.timestamp > 0
          ? position.timestamp
          : Date.now();
        setFix({
          latitude,
          longitude,
          accuracy_m: accuracy,
          recorded_at: new Date(timestamp).toISOString(),
        });
        setLocState("ready");
      },
      (error) => {
        setLocState("error");
        setLocError(geoErrorMessage(error));
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const handleSubmit = async () => {
    setSubmitError(null);
    if (!e164Phone || !selectedDistrict || !selectedCategory) {
      setSubmitError("Complete your personal and vehicle details first.");
      return;
    }
    if (!vehicleFile) {
      setSubmitError("Upload a clear photograph of your vehicle.");
      return;
    }
    if (!faceBlob) {
      setSubmitError("Take your live face photograph before submitting.");
      return;
    }
    if (!faceConfirm) {
      setSubmitError(
        "Confirm that the face photograph is a live photograph of you, taken now with your device camera."
      );
      return;
    }
    if (!fix) {
      setSubmitError("Run the location test before submitting.");
      return;
    }

    const client = getSupabaseBrowserClient();
    if (!client) {
      setSubmitError("Photograph storage is not configured in this environment. Check the Supabase configuration and try again.");
      return;
    }

    const vehicleExt =
      vehicleFile.type === "image/png" ? "png" : vehicleFile.type === "image/webp" ? "webp" : "jpg";
    const vehiclePath = buildDriverDocumentPath(userId, "vehicle", vehicleExt);
    const facePath = buildDriverDocumentPath(userId, "face", "jpg");
    const uploaded: string[] = [];
    const cleanup = async () => {
      if (uploaded.length === 0) return;
      try {
        await client.storage.from(DRIVER_DOCUMENTS_BUCKET).remove(uploaded);
      } catch {
        // Best-effort cleanup of documents from a failed submission.
      }
    };

    setSubmitting(true);
    try {
      const vehicleUpload = await client.storage
        .from(DRIVER_DOCUMENTS_BUCKET)
        .upload(vehiclePath, vehicleFile, {
          contentType: vehicleFile.type,
          upsert: false,
          cacheControl: "3600",
        });
      if (vehicleUpload.error) {
        setSubmitting(false);
        setSubmitError(uploadErrorMessage(vehicleUpload.error));
        return;
      }
      uploaded.push(vehiclePath);

      const faceUpload = await client.storage
        .from(DRIVER_DOCUMENTS_BUCKET)
        .upload(facePath, faceBlob, {
          contentType: "image/jpeg",
          upsert: false,
          cacheControl: "3600",
        });
      if (faceUpload.error) {
        await cleanup();
        setSubmitting(false);
        setSubmitError(uploadErrorMessage(faceUpload.error));
        return;
      }
      uploaded.push(facePath);

      const response = await fetch("/api/transport/driver/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          whatsapp_phone: e164Phone,
          residential_address: address.trim(),
          district_id: districtId,
          category_id: categoryId,
          registration_number: normalizedReg,
          vehicle_description: vehicleDescription.trim() || null,
          vehicle_photo_path: vehiclePath,
          face_photo_path: facePath,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; driver_id?: string; status?: string; message?: string; error?: string }
        | null;
      if (!response.ok || !payload?.ok) {
        await cleanup();
        setSubmitting(false);
        setSubmitError(payload?.message || payload?.error || "Your driver registration could not be submitted.");
        return;
      }
      setDone({ driver_id: payload.driver_id, status: payload.status });
      setSubmitting(false);
    } catch {
      await cleanup();
      setSubmitting(false);
      setSubmitError("Your driver registration could not be submitted. Check your connection and try again.");
    }
  };

  if (done) {
    return (
      <div className="space-y-4">
        <FormAlert tone="success">
          Registration submitted. Your status is <strong>Pending verification</strong> —
          an administrator must review your face photograph and approve your driver
          account before you can go online.
        </FormAlert>
        <div className="rounded-2xl border border-border bg-white p-4 text-sm leading-relaxed text-muted shadow-sm">
          <h2 className="text-sm font-bold text-foreground">What happens next</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5">
            <li>An administrator reviews your face photograph, vehicle and details.</li>
            <li>You are notified on your driver dashboard once a decision is made.</li>
            <li>Once verified, sign in daily with your name and WhatsApp number (one-time code) to go online.</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href="/transport/driver-dashboard"
              className="rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
            >
              Open driver dashboard
            </Link>
            <Link
              href="/transport"
              className="rounded-lg border border-border bg-white px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/50"
            >
              Back to Transport
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {STEPS.map((label, index) => {
          const active = index === step;
          const complete = index < step;
          return (
            <li
              key={label}
              className={`rounded-lg border px-1.5 py-1.5 text-center text-[10px] font-semibold leading-tight sm:px-2 sm:text-xs ${
                active
                  ? "border-primary bg-primary-light text-primary-text"
                  : complete
                    ? "border-green-200 bg-green-50 text-green-800"
                    : "border-border bg-white text-muted"
              }`}
            >
              <span className="block text-[10px] opacity-80">Step {index + 1}</span>
              {label}
            </li>
          );
        })}
      </ol>

      {stepError ? <FormAlert tone="error">{stepError}</FormAlert> : null}

      {step === 0 ? (
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-foreground">Personal details</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Use the name and WhatsApp number you will use every day to sign in to
            your driver dashboard. Only verified drivers are shown to passengers.
          </p>
          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Full name
              </span>
              <input
                type="text"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                maxLength={120}
                autoComplete="name"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                WhatsApp number
              </span>
              <input
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="076 123 456 or +232 76 123 456"
                autoComplete="tel"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
              <span className="mt-1 block text-[11px] text-muted">
                {phone.trim() && e164Phone ? `Will be saved as ${formatPhoneForDisplay(e164Phone)}.` : "Shown to signed-in passengers who want to contact you."}
              </span>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Residential address
              </span>
              <textarea
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                rows={2}
                maxLength={240}
                autoComplete="street-address"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                District
              </span>
              <select
                value={districtId}
                onChange={(event) => setDistrictId(event.target.value)}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">Choose your district</option>
                {districts.map((district) => (
                  <option key={district.id} value={district.id}>
                    {district.name} ({district.province})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
      ) : null}

      {step === 1 ? (
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-foreground">Your vehicle</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Choose the vehicle category passengers will see and upload a clear
            photograph of the vehicle.
          </p>
          <div className="mt-4 space-y-3">
            <fieldset>
              <legend className="text-xs font-semibold uppercase tracking-wide text-muted">
                Vehicle category
              </legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {categories.map((category) => {
                  const active = categoryId === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setCategoryId(category.id)}
                      aria-pressed={active}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        active
                          ? "border-primary bg-primary-light text-primary-text"
                          : "border-border bg-white text-foreground hover:border-primary/50"
                      }`}
                    >
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white"
                        style={{ backgroundColor: category.colour }}
                      >
                        <CategoryIcon icon={category.icon} className="h-3.5 w-3.5" />
                      </span>
                      {category.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Vehicle registration number
              </span>
              <input
                type="text"
                value={registrationNumber}
                onChange={(event) => setRegistrationNumber(event.target.value)}
                placeholder="e.g. SL 1234"
                maxLength={32}
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm uppercase text-foreground focus:border-primary focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Vehicle description (optional)
              </span>
              <input
                type="text"
                value={vehicleDescription}
                onChange={(event) => setVehicleDescription(event.target.value)}
                maxLength={300}
                placeholder="e.g. White Toyota Hiace, 15 seats"
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
            <div>
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
                Vehicle photograph
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => handleVehicleFile(event.target.files?.[0] ?? null)}
                className="block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary-light file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary-text"
              />
              <span className="mt-1 block text-[11px] text-muted">
                JPG, PNG or WebP, up to 5 MB. Show the whole vehicle with its number
                plate visible.
              </span>
              {vehicleError ? (
                <div className="mt-2">
                  <FormAlert tone="error">{vehicleError}</FormAlert>
                </div>
              ) : null}
              {vehiclePreview ? (
                <div className="mt-3 overflow-hidden rounded-lg border border-border bg-black">
                  <img
                    src={vehiclePreview}
                    alt="Vehicle photograph preview"
                    className="aspect-[4/3] w-full object-cover"
                  />
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-foreground">Face photograph</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Take a live photograph of your face with your device camera. An
            administrator compares it with your details during verification. The
            photograph is stored privately and is never shown to passengers.
          </p>
          {faceError ? (
            <div className="mt-3" role="alert">
              <FormAlert tone="error">{faceError}</FormAlert>
            </div>
          ) : null}
          {facePhase === "intro" || facePhase === "starting" ? (
            <div className="mt-4 space-y-3">
              <label
                htmlFor="driver-face-consent"
                className="flex items-start gap-3 rounded-lg border border-border bg-gray-50 p-3 text-sm"
              >
                <input
                  id="driver-face-consent"
                  type="checkbox"
                  checked={faceConsent}
                  onChange={(event) => setFaceConsent(event.target.checked)}
                  disabled={facePhase === "starting"}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary-text focus:ring-primary-dark"
                />
                <span>
                  I consent to CITYMarket opening my device camera to take a live
                  photograph of my face and storing it privately for driver
                  verification.
                </span>
              </label>
              <button
                type="button"
                onClick={handleStartCamera}
                disabled={facePhase === "starting"}
                className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
              >
                {facePhase === "starting" ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                    Opening camera…
                  </>
                ) : (
                  "Take live face photograph"
                )}
              </button>
              <p className="text-[11px] leading-relaxed text-muted">
                Uploaded photos cannot be used in place of a live photograph.
              </p>
            </div>
          ) : null}
          {facePhase === "camera" ? (
            <div className="mt-4 space-y-3">
              <div className="overflow-hidden rounded-lg border border-border bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  aria-label="Live face camera preview"
                  style={{ transform: "scaleX(-1)" }}
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
              <p className="text-xs text-muted">
                Live preview. Nothing is saved until you capture and confirm.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleCapture}
                  className="rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover"
                >
                  Capture photograph
                </button>
                <button
                  type="button"
                  onClick={handleCancelCamera}
                  className="rounded-lg border border-border bg-white px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {facePhase === "review" ? (
            <div className="mt-4 space-y-3">
              {faceUrl ? (
                <div className="mx-auto max-w-sm overflow-hidden rounded-lg border border-border bg-black">
                  <img
                    src={faceUrl}
                    alt="Captured live face photograph preview"
                    className="aspect-[4/3] w-full object-cover"
                  />
                </div>
              ) : null}
              <label
                htmlFor="driver-face-confirm"
                className="flex items-start gap-3 rounded-lg border border-border bg-gray-50 p-3 text-sm"
              >
                <input
                  id="driver-face-confirm"
                  type="checkbox"
                  checked={faceConfirm}
                  onChange={(event) => setFaceConfirm(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-border text-primary-text focus:ring-primary-dark"
                />
                <span>
                  I confirm this is a live photograph of me, taken now with my
                  device camera, and it may be used to verify my driver account.
                </span>
              </label>
              <button
                type="button"
                onClick={handleRetake}
                className="rounded-lg border border-border bg-white px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/40"
              >
                Retake photograph
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {step === 3 ? (
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-foreground">Location access test</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Verified drivers share their GPS location with passengers while they are
            online. Test that GPS works on this device now. Location is not shared
            yet — sharing only starts after you are approved and choose GO ONLINE.
          </p>
          {locError ? (
            <div className="mt-3">
              <FormAlert tone="error">{locError}</FormAlert>
            </div>
          ) : null}
          {locState === "ready" && fix ? (
            <div className="mt-3 space-y-3">
              <FormAlert tone="success">
                GPS works on this device. Current position locked
                {fix.accuracy_m !== null ? ` within about ${Math.round(fix.accuracy_m)} m` : ""}.
              </FormAlert>
              <div className="overflow-hidden rounded-xl border border-border">
                <MapShell
                  className="h-56 w-full"
                  initialCenter={{ latitude: fix.latitude, longitude: fix.longitude }}
                  initialZoom={15}
                  interactive={false}
                >
                  <VehicleMarker
                    id="wizard-position"
                    latitude={fix.latitude}
                    longitude={fix.longitude}
                    registrationNumber={normalizedReg || "Vehicle"}
                    colour={selectedCategory?.colour ?? "#f97316"}
                    icon={selectedCategory?.icon ?? "car"}
                    selected
                  />
                  <MapCamera center={{ latitude: fix.latitude, longitude: fix.longitude }} zoom={15} />
                </MapShell>
              </div>
              <p className="text-xs text-muted">
                {formatCoordinate(fix.latitude)}, {formatCoordinate(fix.longitude)}
                {fix.accuracy_m !== null ? ` · ±${Math.round(fix.accuracy_m)} m` : ""}
              </p>
            </div>
          ) : (
            <div className="mt-4">
              <button
                type="button"
                onClick={runLocationTest}
                disabled={locState === "locating"}
                className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
              >
                {locState === "locating" ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                    Getting your location…
                  </>
                ) : (
                  "Test my current location"
                )}
              </button>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Your browser will ask for location permission. Choose Allow. On
                phones, switch GPS / location services on first.
              </p>
            </div>
          )}
          {locState === "ready" && fix ? (
            <button
              type="button"
              onClick={runLocationTest}
              className="mt-3 rounded-lg border border-border bg-white px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40"
            >
              Test again
            </button>
          ) : null}
        </section>
      ) : null}

      {step === 4 ? (
        <section className="rounded-2xl border border-border bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold text-foreground">Review & submit</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Check your details. Nothing has been sent yet. Your account stays
            Pending verification until an administrator approves it.
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Name</dt>
              <dd className="text-right font-semibold text-foreground">{fullName.trim()}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">WhatsApp</dt>
              <dd className="text-right font-semibold text-foreground">
                {e164Phone ? formatPhoneForDisplay(e164Phone) : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">District</dt>
              <dd className="text-right font-semibold text-foreground">
                {selectedDistrict?.name ?? "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Vehicle</dt>
              <dd className="text-right font-semibold text-foreground">
                {selectedCategory?.name ?? "—"} · {normalizedReg || "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Face photograph</dt>
              <dd className="text-right font-semibold text-foreground">
                {faceBlob ? "Live capture ready" : "Missing"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Vehicle photograph</dt>
              <dd className="text-right font-semibold text-foreground">
                {vehicleFile ? vehicleFile.name : "Missing"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Location test</dt>
              <dd className="text-right font-semibold text-foreground">
                {fix ? "Passed" : "Not done"}
              </dd>
            </div>
          </dl>
          {faceUrl ? (
            <div className="mt-4 flex items-center gap-3">
              <div className="h-16 w-16 overflow-hidden rounded-lg border border-border bg-black">
                <img src={faceUrl} alt="Your face photograph" className="h-full w-full object-cover" />
              </div>
              {vehiclePreview ? (
                <div className="h-16 w-24 overflow-hidden rounded-lg border border-border bg-black">
                  <img src={vehiclePreview} alt="Your vehicle" className="h-full w-full object-cover" />
                </div>
              ) : null}
            </div>
          ) : null}
          {submitError ? (
            <div className="mt-4">
              <FormAlert tone="error">{submitError}</FormAlert>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {step > 0 ? (
          <button
            type="button"
            onClick={back}
            disabled={submitting}
            className="rounded-lg border border-border bg-white px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Back
          </button>
        ) : (
          <span />
        )}
        {step === 0 ? (
          <button
            type="button"
            onClick={nextFromPersonal}
            className="rounded-lg bg-primary px-6 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Continue
          </button>
        ) : null}
        {step === 1 ? (
          <button
            type="button"
            onClick={nextFromVehicle}
            className="rounded-lg bg-primary px-6 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover"
          >
            Continue
          </button>
        ) : null}
        {step === 2 ? (
          <button
            type="button"
            onClick={nextFromFace}
            disabled={facePhase === "camera" || facePhase === "starting"}
            className="rounded-lg bg-primary px-6 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            Continue
          </button>
        ) : null}
        {step === 3 ? (
          <button
            type="button"
            onClick={nextFromLocation}
            disabled={!fix}
            className="rounded-lg bg-primary px-6 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            Continue
          </button>
        ) : null}
        {step === 4 ? (
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className="flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-bold text-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/30 border-t-foreground" />
                Submitting registration…
              </>
            ) : (
              "Submit driver registration"
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}
