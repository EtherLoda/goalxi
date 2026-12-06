"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import AvatarField from "@/components/settings/AvatarField";
import { api, type User } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

interface UserProfileFormProps {
    user: User;
    onSaved?: (user: User) => void;
}

const MAX_BIO = 2000;
const MIN_NICK = 4;
const MAX_NICK = 20;

function stateFromUser(user: User): { nickname: string; bio: string } {
    return {
        nickname: user.nickname ?? "",
        bio: user.bio ?? "",
    };
}

export default function UserProfileForm({ user, onSaved }: UserProfileFormProps) {
    const t = useTranslations("settings.user.profile");
    const tCommon = useTranslations();
    const { refreshUser } = useAuth();

    const [state, setState] = useState(() => stateFromUser(user));
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);

    useEffect(() => {
        setState({
            nickname: user.nickname ?? "",
            bio: user.bio ?? "",
        });
    }, [user.id, user.nickname, user.bio]);

    const trimmedNickname = state.nickname.trim();
    const bioValid = state.bio.length <= MAX_BIO;
    const nicknameValid =
        trimmedNickname.length >= MIN_NICK && trimmedNickname.length <= MAX_NICK;

    const canSubmit = nicknameValid && bioValid && !isSaving;

    // The avatar uploads on its own route and is saved there; the form only
    // propagates the fresh user so the AuthContext copy stays in step.
    const handleAvatarSaved = async (updated: User) => {
        onSaved?.(updated);
        await refreshUser?.();
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setSuccess(false);
        setIsSaving(true);
        try {
            const updated = await api.users.updateMe({
                nickname: trimmedNickname,
                bio: state.bio.trim() || null,
            });
            setSuccess(true);
            onSaved?.(updated);
            // Sync the AuthContext copy so other pages (forum avatar,
            // top-right user pill) see the new value without a refresh.
            await refreshUser?.();
            setTimeout(() => setSuccess(false), 3000);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : tCommon("common.error"));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-6">
            <div>
                <label className="block font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant mb-1.5">
                    {t("nickname")}
                    <span className="text-error ml-1">*</span>
                </label>
                <input
                    type="text"
                    value={state.nickname}
                    onChange={(e) => setState((s) => ({ ...s, nickname: e.target.value }))}
                    minLength={MIN_NICK}
                    maxLength={MAX_NICK}
                    required
                    className={inputClass}
                />
                <p className="mt-1 text-xs text-on-surface-variant">
                    {t("nicknameHint")}
                </p>
            </div>

            <AvatarField user={user} onSaved={handleAvatarSaved} />

            <div>
                <label className="block font-label text-[10px] font-black uppercase tracking-widest text-on-surface-variant mb-1.5">
                    {t("bio")}
                </label>
                <textarea
                    value={state.bio}
                    onChange={(e) => setState((s) => ({ ...s, bio: e.target.value }))}
                    maxLength={MAX_BIO}
                    rows={4}
                    className={`${inputClass} resize-y`}
                />
                <p className="mt-1 text-xs text-on-surface-variant">
                    {t("bioHint", { max: MAX_BIO, current: state.bio.length })}
                </p>
            </div>

            {error && (
                <div className="px-4 py-3 rounded-lg border border-error/30 bg-error/10 text-error text-sm">
                    {error}
                </div>
            )}
            {success && (
                <div className="px-4 py-3 rounded-lg border border-primary/30 bg-primary/10 text-primary text-sm">
                    {t("saved")}
                </div>
            )}

            <div className="flex items-center gap-3 pt-2">
                <button
                    type="submit"
                    disabled={!canSubmit}
                    className="px-5 py-2.5 rounded-lg bg-primary text-on-primary font-headline text-sm font-bold uppercase tracking-widest disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
                >
                    {isSaving ? t("saving") : t("save")}
                </button>
            </div>
        </form>
    );
}

const inputClass =
    "w-full px-3 py-2.5 bg-surface-container-low border border-outline-variant/20 rounded-lg font-body text-sm text-on-surface focus:outline-none focus:border-primary transition-colors";
