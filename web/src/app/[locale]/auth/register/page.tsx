"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { CN_PROVINCES, getCountryLabel } from "@/lib/regions";
import { setPendingCrest, clearPendingCrest } from "@/lib/pending-crest";
import { teamInitials } from "@/lib/team-initials";
import StadiumBackdrop from "@/components/auth/StadiumBackdrop";
import ImageCropDialog from "@/components/media/ImageCropDialog";
import { AppIcon } from "@/components/icons/AppIcon";
import { AnimatedIcon } from "@/components/icons/AnimatedIcon";

type RegisterStep = 1 | 2;

const USERNAME_RE = /^[A-Za-z0-9]{6,20}$/;
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d)[\x21-\x7E]{6,64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BIO = 2000;

const INPUT_CLASS =
  "w-full bg-surface-container-lowest border border-white/10 rounded-xl px-4 py-3 font-body text-sm text-on-surface placeholder:text-on-surface-variant/40 focus:border-primary focus:outline-none transition-colors";

export default function RegisterPage() {
  const t = useTranslations();
  const { login } = useAuth();
  const params = useParams();
  const locale = (params.locale as string) || "en";

  const [step, setStep] = useState<RegisterStep>(1);

  // Step 1 — Account credentials (simple account + password, optional unverified email)
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isChecking, setIsChecking] = useState(false);

  // Step 2 — Club setup
  const [teamName, setTeamName] = useState("");
  const [country] = useState("CN");
  const [province, setProvince] = useState("");
  const [bio, setBio] = useState("");
  const [crestFile, setCrestFile] = useState<File | null>(null);
  const [crestPreviewUrl, setCrestPreviewUrl] = useState<string | null>(null);
  const [isCropOpen, setIsCropOpen] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Release object URL when crest preview changes or component unmounts
  useEffect(() => {
    if (!crestPreviewUrl) return;
    return () => URL.revokeObjectURL(crestPreviewUrl);
  }, [crestPreviewUrl]);

  const validateStep1 = (): string | null => {
    const trimmedUser = username.trim();
    if (!USERNAME_RE.test(trimmedUser)) {
      return t("auth.register.errors.usernameInvalid");
    }
    if (password.length < 6 || password.length > 64) {
      return t("auth.register.errors.passwordLength");
    }
    if (!PASSWORD_RE.test(password)) {
      return t("auth.register.errors.passwordChars");
    }
    if (password !== confirm) {
      return t("auth.register.errors.passwordMismatch");
    }
    const trimmedEmail = email.trim();
    if (trimmedEmail && !EMAIL_RE.test(trimmedEmail)) {
      return t("auth.register.errors.emailInvalid");
    }
    return null;
  };

  const validateStep2 = (): string | null => {
    const trimmedTeam = teamName.trim();
    if (trimmedTeam.length < 4 || trimmedTeam.length > 24) {
      return t("auth.register.errors.teamNameLength");
    }
    if (!province) {
      return t("auth.register.errors.provinceRequired");
    }
    if (bio.length > MAX_BIO) {
      return t("auth.register.errors.bioTooLong");
    }
    return null;
  };

  const handleNextStep = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateStep1();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setIsChecking(true);
    try {
      const check = await api.auth.checkAvailability({
        username: username.trim(),
        email: email.trim() || undefined,
      });
      if (!check.usernameAvailable) {
        setError(t("auth.register.errors.usernameTaken"));
        return;
      }
      if (email.trim() && !check.emailAvailable) {
        setError(t("auth.register.errors.emailTaken"));
        return;
      }
      setStep(2);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("auth.register.errors.failed"),
      );
    } finally {
      setIsChecking(false);
    }
  };

  const handleCrestCropped = async (file: File) => {
    const preview = URL.createObjectURL(file);
    setCrestFile(file);
    setCrestPreviewUrl(preview);
  };

  const handleRemoveCrest = () => {
    setCrestFile(null);
    setCrestPreviewUrl(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const step1Error = validateStep1();
    if (step1Error) {
      setStep(1);
      setError(step1Error);
      return;
    }
    const step2Error = validateStep2();
    if (step2Error) {
      setError(step2Error);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const trimmedUsername = username.trim();
      const trimmedEmail = email.trim();
      const trimmedTeamName = teamName.trim();

      const check = await api.auth.checkAvailability({
        teamName: trimmedTeamName,
      });
      if (!check.teamNameAvailable) {
        setError(t("auth.register.errors.teamNameTaken"));
        return;
      }

      await api.auth.register({
        username: trimmedUsername,
        password,
        email: trimmedEmail || undefined,
        teamName: trimmedTeamName,
        country,
        province,
        bio: bio.trim() || undefined,
        preferredLanguage: locale,
      });

      if (crestFile) {
        await setPendingCrest(crestFile);
      } else {
        clearPendingCrest();
      }

      // Auto-login with username + password; AuthContext routes to `/onboarding/select`.
      await login(trimmedUsername, password);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("auth.register.errors.failed");
      // If a concurrent signup took the username, email, or club name, handle cleanly.
      const lower = message.toLowerCase();
      if (lower.includes("team name")) {
        setError(t("auth.register.errors.teamNameTaken"));
      } else if (lower.includes("username") || lower.includes("email")) {
        setStep(1);
        setError(message);
      } else {
        setError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmMismatch = confirm.length > 0 && password !== confirm;

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <StadiumBackdrop />

      <div className="relative z-10 w-full max-w-lg">
        {/* Brand Wordmark */}
        <div className="text-center mb-8">
          <Link href={`/${locale}`} className="inline-block">
            <span className="font-headline font-black text-2xl tracking-tighter text-primary uppercase">
              GoalXi
            </span>
          </Link>
        </div>

        <div className="glass-panel rounded-2xl p-8 sm:p-10">
          {/* Two-step progress header */}
          <nav
            aria-label="Registration steps"
            className="mb-7"
            data-testid="register-stepper"
          >
            <ol className="grid grid-cols-2 gap-3">
              <li>
                <button
                  type="button"
                  onClick={() => {
                    if (step === 2 && !isSubmitting) {
                      setError(null);
                      setStep(1);
                    }
                  }}
                  aria-current={step === 1 ? "step" : undefined}
                  disabled={step === 1 || isSubmitting}
                  className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                    step === 1
                      ? "bg-primary/10 border border-primary/40"
                      : "bg-surface-container-lowest/70 border border-white/5 hover:border-white/15 cursor-pointer"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-headline text-xs font-black ${
                      step === 1
                        ? "bg-primary text-on-primary"
                        : "bg-primary/20 text-primary"
                    }`}
                  >
                    {step > 1 ? (
                      <AppIcon name="check" className="text-sm" />
                    ) : (
                      "01"
                    )}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`font-label text-[11px] font-black uppercase tracking-widest truncate ${
                        step === 1 ? "text-primary" : "text-on-surface"
                      }`}
                    >
                      {t("auth.register.stepAccount")}
                    </p>
                  </div>
                </button>
              </li>

              <li>
                <div
                  aria-current={step === 2 ? "step" : undefined}
                  className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 ${
                    step === 2
                      ? "bg-primary/10 border border-primary/40"
                      : "bg-surface-container-lowest/40 border border-white/5 opacity-60"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-headline text-xs font-black ${
                      step === 2
                        ? "bg-primary text-on-primary"
                        : "bg-white/5 text-on-surface-variant"
                    }`}
                  >
                    02
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`font-label text-[11px] font-black uppercase tracking-widest truncate ${
                        step === 2 ? "text-primary" : "text-on-surface-variant"
                      }`}
                    >
                      {t("auth.register.stepClub")}
                    </p>
                  </div>
                </div>
              </li>
            </ol>
          </nav>

          {/* Header title changes with step */}
          <div className="mb-7">
            <h1 className="font-headline text-3xl font-black text-on-surface mb-1.5">
              {step === 1
                ? t("auth.register.title")
                : t("auth.register.clubTitle")}
            </h1>
            <p className="font-body text-sm text-on-surface-variant">
              {step === 1
                ? t("auth.register.subtitle")
                : t("auth.register.clubSubtitle")}
            </p>
          </div>

          {step === 1 ? (
            <form
              onSubmit={handleNextStep}
              className="space-y-5"
              data-testid="register-step-1"
            >
              {/* Username */}
              <div>
                <label className="block font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2">
                  {t("auth.register.username")}
                  <span className="text-error ml-1">*</span>
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  minLength={6}
                  maxLength={20}
                  className={INPUT_CLASS}
                  required
                  data-testid="register-username"
                />
                <p className="mt-1.5 font-body text-xs text-on-surface-variant/70">
                  {t("auth.register.usernameHint")}
                </p>
              </div>

              {/* Password */}
              <div>
                <label className="block font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2">
                  {t("auth.register.password")}
                  <span className="text-error ml-1">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={6}
                    maxLength={64}
                    className={`${INPUT_CLASS} pr-12`}
                    placeholder="••••••••"
                    required
                    data-testid="register-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    <AnimatedIcon
                      slot="password-visibility"
                      active={showPassword}
                      size={20}
                    />
                  </button>
                </div>
                <p className="mt-1.5 font-body text-xs text-on-surface-variant/70">
                  {t("auth.register.passwordHint")}
                </p>
              </div>

              {/* Confirm Password */}
              <div>
                <label className="block font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2">
                  {t("auth.register.confirmPassword")}
                  <span className="text-error ml-1">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    minLength={6}
                    className={`${INPUT_CLASS} pr-12 ${
                      confirmMismatch ? "border-error/60 focus:border-error" : ""
                    }`}
                    placeholder="••••••••"
                    required
                    data-testid="register-confirm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label="Toggle confirm password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    <AnimatedIcon
                      slot="password-visibility"
                      active={showConfirm}
                      size={20}
                    />
                  </button>
                </div>
                {confirmMismatch && (
                  <p className="mt-1.5 font-body text-xs text-error">
                    {t("auth.register.errors.passwordMismatch")}
                  </p>
                )}
              </div>

              {/* Optional Email (no verification) */}
              <div className="pt-1 border-t border-white/5">
                <div className="flex items-center justify-between mb-2 mt-4">
                  <label className="font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                    {t("auth.register.email")}
                  </label>
                  <span className="rounded-md bg-white/5 px-2 py-0.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/80">
                    {t("auth.register.optional")}
                  </span>
                </div>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={INPUT_CLASS}
                  placeholder={t("auth.register.emailPlaceholder")}
                  data-testid="register-email"
                />
                <p className="mt-1.5 font-body text-xs text-on-surface-variant/70">
                  {t("auth.register.emailHint")}
                </p>
              </div>

              {error && (
                <div className="p-3 bg-error/15 border border-error/30 rounded-xl text-error text-sm flex items-start gap-2">
                  <AppIcon name="error" className="text-base shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isChecking}
                data-testid="register-next"
                className="w-full py-3.5 bg-primary text-on-primary font-headline font-bold text-sm uppercase tracking-widest rounded-xl hover:opacity-90 transition-opacity mt-2 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              >
                <span>
                  {isChecking
                    ? t("auth.register.checkingAccount")
                    : t("auth.register.nextStep")}
                </span>
                {!isChecking && (
                  <AppIcon name="arrow_forward" className="text-base" />
                )}
              </button>
            </form>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="space-y-5"
              data-testid="register-step-2"
            >
              {/* Compact account summary chip */}
              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-container-lowest/70 border border-white/5 px-4 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AppIcon
                    name="person"
                    className="text-base text-primary shrink-0"
                  />
                  <span className="font-body text-sm font-semibold text-on-surface truncate">
                    {username.trim()}
                  </span>
                  {email.trim() && (
                    <span className="font-body text-xs text-on-surface-variant/70 truncate hidden sm:inline">
                      · {email.trim()}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(1);
                  }}
                  disabled={isSubmitting}
                  className="font-label text-[11px] font-bold uppercase tracking-wider text-primary hover:underline shrink-0 disabled:opacity-40"
                >
                  {t("auth.register.editAccount")}
                </button>
              </div>

              {/* Crest (optional) + Club Name (required) */}
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="shrink-0">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                      {t("auth.register.crest")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCropOpen(true)}
                    disabled={isSubmitting}
                    aria-label={t("auth.register.crestUpload")}
                    className="group relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-surface-container-lowest transition-colors hover:border-primary/50"
                  >
                    {crestPreviewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={crestPreviewUrl}
                        alt={teamName || t("auth.register.crest")}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1 text-on-surface-variant group-hover:text-primary transition-colors">
                        {teamName.trim() ? (
                          <span className="font-headline text-2xl font-black tracking-wide text-primary">
                            {teamInitials(teamName.trim())}
                          </span>
                        ) : (
                          <AppIcon name="shield" className="text-2xl" />
                        )}
                        <span className="font-label text-[9px] font-bold uppercase tracking-wider">
                          {t("auth.register.crestUpload")}
                        </span>
                      </div>
                    )}
                  </button>
                  {crestPreviewUrl && (
                    <div className="mt-1.5 flex items-center justify-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setIsCropOpen(true)}
                        disabled={isSubmitting}
                        className="text-primary font-semibold hover:underline"
                      >
                        {t("auth.register.crestReplace")}
                      </button>
                      <span className="text-white/20">·</span>
                      <button
                        type="button"
                        onClick={handleRemoveCrest}
                        disabled={isSubmitting}
                        className="text-on-surface-variant hover:text-error transition-colors"
                      >
                        {t("auth.register.crestRemove")}
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 w-full min-w-0">
                  <label className="block font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2">
                    {t("auth.register.teamName")}
                    <span className="text-error ml-1">*</span>
                  </label>
                  <input
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    minLength={4}
                    maxLength={24}
                    className={INPUT_CLASS}
                    required
                    data-testid="register-team-name"
                  />
                  <p className="mt-1.5 font-body text-xs text-on-surface-variant/70">
                    {t("auth.register.teamNameHint")}
                  </p>
                  <p className="mt-1 font-body text-[11px] text-on-surface-variant/55">
                    {t("auth.register.crestHint")}
                  </p>
                </div>
              </div>

              {/* Country (locked CN) + Province (required, locked after founding) */}
              <div className="rounded-xl bg-surface-container-lowest/60 border border-white/5 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-label text-[11px] font-black uppercase tracking-widest text-on-surface-variant">
                    <AppIcon name="place" className="text-sm text-primary" />
                    {t("auth.register.regionSection")}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-secondary/90">
                    <AppIcon name="lock" className="text-xs" />
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-label text-[10px] font-bold uppercase tracking-widest text-on-surface-variant mb-1.5">
                      {t("auth.register.country")}
                    </label>
                    <div className="flex items-center justify-between rounded-xl bg-surface-container/60 border border-white/5 px-3.5 py-2.5 text-sm text-on-surface-variant">
                      <span className="font-body font-medium text-on-surface">
                        {getCountryLabel(country, locale)}
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-variant/70">
                        {country}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block font-label text-[10px] font-bold uppercase tracking-widest text-on-surface-variant mb-1.5">
                      {t("auth.register.province")}
                      <span className="text-error ml-1">*</span>
                    </label>
                    <div className="relative">
                      <select
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        required
                        data-testid="register-province"
                        className={`${INPUT_CLASS} py-2.5 pr-9 appearance-none cursor-pointer`}
                      >
                        <option value="" disabled className="bg-surface-container-lowest text-on-surface-variant">
                          {t("auth.register.provincePlaceholder")}
                        </option>
                        {CN_PROVINCES.map((p) => (
                          <option
                            key={p.value}
                            value={p.value}
                            className="bg-surface-container-lowest text-on-surface"
                          >
                            {locale.startsWith("zh") ? p.zh : p.en}
                          </option>
                        ))}
                      </select>
                      <AppIcon
                        name="expand_more"
                        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-base text-on-surface-variant"
                      />
                    </div>
                  </div>
                </div>

                <p className="flex items-start gap-1.5 font-body text-xs text-on-surface-variant/75">
                  <AppIcon
                    name="lock"
                    className="text-xs text-secondary/80 shrink-0 mt-0.5"
                  />
                  <span>{t("auth.register.regionLockedHint")}</span>
                </p>
              </div>

              {/* Optional Club Bio */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="font-label text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                    {t("auth.register.bio")}
                  </label>
                  <span className="rounded-md bg-white/5 px-2 py-0.5 font-label text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/80">
                    {t("auth.register.optional")}
                  </span>
                </div>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={MAX_BIO}
                  rows={3}
                  className={`${INPUT_CLASS} resize-y`}
                  placeholder={t("auth.register.bioPlaceholder")}
                  data-testid="register-bio"
                />
                <div className="mt-1 flex justify-end">
                  <span className="font-mono text-[11px] tabular-nums text-on-surface-variant/60">
                    {t("auth.register.bioCounter", {
                      current: bio.length,
                      max: MAX_BIO,
                    })}
                  </span>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-error/15 border border-error/30 rounded-xl text-error text-sm flex items-start gap-2">
                  <AppIcon name="error" className="text-base shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Footer buttons */}
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(1);
                  }}
                  disabled={isSubmitting}
                  data-testid="register-back"
                  className="px-4 py-3.5 bg-surface-container-lowest border border-white/10 text-on-surface font-headline font-bold text-xs uppercase tracking-widest rounded-xl hover:bg-surface-container transition-colors disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  <AppIcon name="arrow_back" className="text-sm" />
                  <span>{t("auth.register.backStep")}</span>
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  data-testid="register-submit"
                  className="flex-1 py-3.5 bg-primary text-on-primary font-headline font-bold text-sm uppercase tracking-widest rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting
                    ? t("auth.register.submitting")
                    : t("auth.register.submit")}
                </button>
              </div>
            </form>
          )}

          {/* Divider */}
          <div className="flex items-center gap-4 my-6">
            <div className="flex-1 h-px bg-white/10" />
            <span className="font-label text-[10px] text-on-surface-variant uppercase tracking-widest">
              or
            </span>
            <div className="flex-1 h-px bg-white/10" />
          </div>

          {/* Login link */}
          <p className="text-center font-body text-sm text-on-surface-variant">
            {t("auth.register.hasAccount")}{" "}
            <Link
              href={`/${locale}/auth/login`}
              className="text-primary font-bold hover:underline"
            >
              {t("nav.login")}
            </Link>
          </p>
        </div>
      </div>

      {isCropOpen && (
        <ImageCropDialog
          currentUrl={crestPreviewUrl}
          onUpload={handleCrestCropped}
          onClose={() => setIsCropOpen(false)}
          onError={(msg) => setError(msg)}
        />
      )}
    </div>
  );
}
