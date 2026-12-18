import { useState, type FormEvent } from "react";
import { Check, Copy, MessageSquare, Pencil, Share2, Trash2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  REMINDER_INTERVAL_OPTIONS,
  loadDailyReminderSettings,
  requestDailyReminderPermission,
  saveDailyReminderSettings,
} from "@/lib/dailyReminder";
import { syncReminderPreferencesAndSchedule } from "@/lib/reminderPreferences";
import { loadAutoCheckinEnabled, maybeAutoCheckin, saveAutoCheckinEnabled } from "@/lib/autoCheckin";
import { Capacitor } from "@capacitor/core";
import { initializeAttentionBadge } from "@/lib/attentionBadge";
import { logoutUser, requestPasswordReset, updateCurrentUsername } from "@/lib/auth";
import { clearAppStorage } from "@/lib/utils";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/lib/supabase";
import { APP_STORE_URL, buildAddMateLink, buildInviteMessage } from "@/lib/mateInvite";
import { listSharedGroups } from "@/lib/sharedGroups";
import { requestAppleAuthorizationCode } from "@/lib/appleSignIn";

const Profile = () => {
  const navigate = useNavigate();
  const initialReminderSettings = loadDailyReminderSettings();
  const user = useCurrentUser();

  const [dailyReminderEnabled, setDailyReminderEnabled] = useState(initialReminderSettings.enabled);
  const [reminderTime, setReminderTime] = useState(initialReminderSettings.time);
  const [reminderIntervalDays, setReminderIntervalDays] = useState(initialReminderSettings.intervalDays);
  const [autoCheckinEnabled, setAutoCheckinEnabled] = useState(() => loadAutoCheckinEnabled());
  const isNativeIos = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
  const [resetRequested, setResetRequested] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [savedUsername, setSavedUsername] = useState<string | null>(null);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [editingUsername, setEditingUsername] = useState(false);
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameSaved, setUsernameSaved] = useState(false);
  const shareUserCode = user?.userCode ?? "";
  const hasShareUserCode = shareUserCode.trim().length > 0;
  const shareInviteMessage = buildInviteMessage(shareUserCode);

  const handleSaveUsername = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || savingUsername) return;
    setSavingUsername(true);
    setUsernameError(null);
    setUsernameSaved(false);
    try {
      const username = await updateCurrentUsername(usernameDraft);
      setSavedUsername(username);
      setEditingUsername(false);
      setUsernameSaved(true);
    } catch (failure) {
      setUsernameError(failure instanceof Error ? failure.message : "Couldn't save your username. Please try again.");
    } finally {
      setSavingUsername(false);
    }
  };

  const persistReminderSettings = (nextEnabled: boolean, nextTime: string, nextIntervalDays = reminderIntervalDays) => {
    const settings = {
      enabled: nextEnabled,
      time: nextTime,
      intervalDays: nextIntervalDays,
    };
    saveDailyReminderSettings(settings);
    void syncReminderPreferencesAndSchedule(settings).then(() => initializeAttentionBadge());
  };

  const handleToggleAutoCheckin = (checked: boolean) => {
    setAutoCheckinEnabled(checked);
    saveAutoCheckinEnabled(checked);
    if (checked) void maybeAutoCheckin();
  };

  const handleToggleReminder = async (checked: boolean) => {
    if (!checked) {
      setDailyReminderEnabled(false);
      persistReminderSettings(false, reminderTime);
      return;
    }

    const hasPermission = await requestDailyReminderPermission();
    if (!hasPermission) {
      alert("Allow notifications to enable check-in reminders.");
      setDailyReminderEnabled(false);
      persistReminderSettings(false, reminderTime);
      return;
    }

    setDailyReminderEnabled(true);
    persistReminderSettings(true, reminderTime);
  };

  const handleChangeReminderTime = (value: string) => {
    setReminderTime(value);
    persistReminderSettings(dailyReminderEnabled, value);
  };

  const handleChangeReminderInterval = (value: number) => {
    setReminderIntervalDays(value);
    persistReminderSettings(dailyReminderEnabled, reminderTime, value);
  };

  const [shareOpen, setShareOpen] = useState(false);

  const handleLogout = async () => {
    clearAppStorage();
    await logoutUser();
    navigate("/auth");
  };

  const handleResetPassword = async () => {
    if (resetRequested || isSending) {
      return;
    }

    setIsSending(true);
    setResetError(null);
    try {
      if (!user?.email) throw new Error("Your email could not be loaded. Please sign in again.");
      await requestPasswordReset(user.email);
      setResetRequested(true);
    } catch (failure) {
      setResetError(failure instanceof Error ? failure.message : "Couldn't send a reset email. Please try again.");
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (isDeletingAccount) {
      return;
    }

    setIsDeletingAccount(true);

    try {
      const ownedGroups = (await listSharedGroups()).filter((group) => group.isOwner);
      const warning = ownedGroups.length > 0
        ? `This permanently deletes your account and the ${ownedGroups.length} shared ${ownedGroups.length === 1 ? "group you own" : "groups you own"} for every member. To keep these groups, cancel and transfer ownership in Groups first. Delete anyway?`
        : "This will permanently delete your account. Are you sure?";
      if (!window.confirm(warning)) return;
      const { data: refreshedData, error: refreshError } = await supabase.auth.refreshSession();
      const accessToken = refreshedData.session?.access_token;

      if (refreshError || !accessToken) {
        throw new Error("You must be logged in to delete your account.");
      }

      const deleteAccount = (appleAuthorizationCode?: string) => supabase.functions.invoke("delete-account", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { deleteOwnedSharedGroups: ownedGroups.length > 0, appleAuthorizationCode },
      });
      let { error } = await deleteAccount();
      if (error) {
        const response = "context" in error && error.context instanceof Response ? error.context : null;
        const details = response ? await response.json().catch(() => null) as { code?: string; error?: string } | null : null;
        if (details?.code === "APPLE_REAUTH_REQUIRED") {
          const code = await requestAppleAuthorizationCode();
          ({ error } = await deleteAccount(code));
        } else {
          throw new Error(details?.error || "Failed to delete account. Please try again.");
        }
      }
      if (error) {
        const response = "context" in error && error.context instanceof Response ? error.context : null;
        const details = response ? await response.json().catch(() => null) as { error?: string } | null : null;
        throw new Error(details?.error || "Failed to delete account. Please try again.");
      }

      clearAppStorage();
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError) {
        console.warn("Local sign-out warning after account deletion:", signOutError);
      }
      navigate("/auth", { replace: true });
    } catch (error) {
      console.error("Unexpected delete account error:", error);
      const message = error instanceof Error ? error.message : "Failed to delete account.";
      alert(message);
    } finally {
      setIsDeletingAccount(false);
    }
  };

  if (user === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-muted-foreground">
        Loading profile...
      </div>
    );
  }

  if (user === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-muted-foreground px-5 text-center">
        <div>
          <p className="text-lg font-medium">Unable to load profile</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account appears to be authenticated, but profile details could not be retrieved.
            Refresh the page or log out and back in to recover.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background max-w-md mx-auto relative">
      <div className="px-5 pb-6 nuj-safe-top-section">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mb-8"
        >
          <ArrowLeft size={18} />
          <span className="text-sm">Back</span>
        </button>

        <h1 className="text-2xl font-bold tracking-tight">Profile</h1>
        <p className="text-muted-foreground text-sm mt-1">Your account and reminders</p>
      </div>

      <div className="px-5 space-y-4 nuj-safe-bottom-page">
        <div className="nuj-card p-4 space-y-4">
          <div>
            <Label htmlFor="profile-username">Username</Label>
            {editingUsername ? (
              <form onSubmit={(event) => void handleSaveUsername(event)} className="mt-2 space-y-3">
                <Input id="profile-username" value={usernameDraft} onChange={(event) => setUsernameDraft(event.target.value)}
                  autoFocus autoComplete="nickname" maxLength={80} required disabled={savingUsername}
                  aria-invalid={Boolean(usernameError)} aria-describedby={usernameError ? "username-error" : undefined} />
                <div className="flex items-center gap-4">
                  <button type="submit" disabled={savingUsername || !usernameDraft.trim()} className="flex items-center gap-1.5 text-sm font-medium disabled:opacity-50"><Check size={16} />{savingUsername ? "Saving..." : "Save"}</button>
                  <button type="button" disabled={savingUsername} onClick={() => { setEditingUsername(false); setUsernameError(null); }} className="flex items-center gap-1.5 text-sm text-muted-foreground disabled:opacity-50"><X size={16} />Cancel</button>
                </div>
                {usernameError && <p id="username-error" role="alert" className="text-xs text-destructive">{usernameError}</p>}
              </form>
            ) : (
              <div className="mt-2 flex items-center gap-2">
                <Input id="profile-username" value={savedUsername ?? user.username} readOnly className="min-w-0 flex-1" />
                <button type="button" aria-label="Edit username" title="Edit username" className="shrink-0 p-2 text-muted-foreground hover:text-foreground"
                  onClick={() => { setUsernameDraft(savedUsername ?? user.username); setUsernameError(null); setUsernameSaved(false); setEditingUsername(true); }}><Pencil size={17} /></button>
              </div>
            )}
            {usernameSaved && <p role="status" className="mt-2 text-xs text-muted-foreground">Username saved.</p>}
          </div>
          {user.email && (
            <div>
              <Label>Email</Label>
              <Input value={user.email} readOnly className="mt-2" />
            </div>
          )}
          <div className="flex items-center gap-2">
            <Label>NUJ code:</Label>
            <span className="text-sm text-muted-foreground">{hasShareUserCode ? shareUserCode : "Generating..."}</span>
            <button
              type="button"
              className="ml-2 p-1 rounded hover:bg-accent transition-colors"
              title="Copy NUJ code"
              disabled={!hasShareUserCode}
              onClick={() => {
                if (!hasShareUserCode) return;
                navigator.clipboard.writeText(shareUserCode);
              }}
            >
              <Copy size={16} />
            </button>
            <button
              type="button"
              className="ml-1 p-1 rounded hover:bg-accent transition-colors"
              title="Send to mate"
              disabled={!hasShareUserCode}
              onClick={() => setShareOpen(true)}
            >
              <Share2 size={16} />
            </button>
          </div>
          <button
            type="button"
            onClick={handleResetPassword}
            disabled={resetRequested || isSending}
            className="text-xs font-medium lowercase text-muted-foreground underline underline-offset-4 hover:text-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSending ? "sending..." : "reset password"}
          </button>
          {resetRequested && <p role="status" className="text-xs text-muted-foreground">Reset link sent. Check your email.</p>}
          {resetError && <p role="alert" className="text-xs text-destructive">{resetError}</p>}
          {/* Share Dialog */}
          <Dialog open={shareOpen} onOpenChange={setShareOpen}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>Send your NUJ code</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div
                  className="rounded-md border border-input bg-background px-3 py-2 text-sm leading-relaxed"
                  aria-label="NUJ invite message"
                >
                  <p>
                    Join me on {" "}
                    <a
                      href={APP_STORE_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2"
                    >
                      NUJ
                    </a>
                    . Stay connected.
                  </p>
                  <p className="mt-3 break-all">Tap to add me as a mate: <span className="underline underline-offset-2">{buildAddMateLink(shareUserCode)}</span></p>
                  <p className="mt-3">Or add me using my NUJ code: {shareUserCode}</p>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(shareInviteMessage);
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl bg-muted/50 hover:bg-muted transition-colors text-left"
                >
                  <Copy size={17} className="text-muted-foreground" />
                  <span className="text-sm font-medium">Copy message</span>
                </button>
                <button
                  onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(shareInviteMessage)}`, "_self")}
                  className="w-full flex items-center gap-3 p-3 rounded-xl bg-muted/50 hover:bg-muted transition-colors text-left"
                >
                  <MessageSquare size={17} className="text-muted-foreground" />
                  <span className="text-sm font-medium">WhatsApp</span>
                </button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        <div className="nuj-card p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-medium text-sm">Check-in reminder</p>
              {dailyReminderEnabled && (
                <p className="text-xs text-muted-foreground mt-1">
                  {`${reminderIntervalDays === 1 ? "Every day" : `Every ${reminderIntervalDays} days`} at ${reminderTime}`}
                </p>
              )}
            </div>
            <Switch
              checked={dailyReminderEnabled}
              onCheckedChange={handleToggleReminder}
              aria-label="Enable check-in reminder"
            />
          </div>

          {dailyReminderEnabled && (
            <>
              <div>
                <Label htmlFor="reminder-time">Time</Label>
                <Input
                  id="reminder-time"
                  type="time"
                  value={reminderTime}
                  onChange={(event) => handleChangeReminderTime(event.target.value)}
                  className="mt-2 w-[50%] max-w-[50%] min-w-0"
                />
              </div>

              <div>
                <Label id="reminder-interval-label">How often</Label>
                <div role="radiogroup" aria-labelledby="reminder-interval-label" className="mt-2 flex gap-1.5">
                  {REMINDER_INTERVAL_OPTIONS.map((days) => {
                    const selected = days === reminderIntervalDays;
                    return (
                      <button
                        key={days}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={days === 1 ? "Every day" : `Every ${days} days`}
                        onClick={() => handleChangeReminderInterval(days)}
                        className={`flex-1 h-8 rounded-full text-xs font-medium transition-colors ${
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:bg-secondary hover:text-foreground"
                        }`}
                      >
                        {days === 1 ? "Daily" : days}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="nuj-card p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-medium text-sm">Count opening NUJ as a check-in</p>
              <p className="text-xs text-muted-foreground mt-1">
                Opening the app is enough to let your mates know you're around today.
              </p>
            </div>
            <Switch
              checked={autoCheckinEnabled}
              onCheckedChange={handleToggleAutoCheckin}
              aria-label="Count opening NUJ as a check-in"
            />
          </div>

          {isNativeIos && (
            <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground space-y-1.5">
              <p className="font-medium text-foreground text-sm">Check in without opening the app</p>
              <p>Tap <span className="font-medium text-foreground">👍 I'm good</span> on a reminder, or long-press the NUJ icon.</p>
              <p>Say <span className="font-medium text-foreground">“Check in on NUJ”</span> to Siri, or add it to a Shortcuts automation, the Action Button or an NFC tag.</p>
            </div>
          )}
        </div>

        <button
          onClick={handleLogout}
          disabled={isDeletingAccount}
          className="w-full h-11 rounded-md border border-input bg-background hover:bg-accent hover:text-accent-foreground transition-colors text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
        >
          Log out
        </button>
      </div>

      <button
        onClick={handleDeleteAccount}
        disabled={isDeletingAccount}
        aria-label="Delete account"
        title="Delete account"
        className="absolute bottom-5 right-5 h-9 w-9 rounded-full border border-destructive/50 text-destructive bg-background/90 backdrop-blur-sm flex items-center justify-center hover:bg-destructive/10 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
};

export default Profile;
