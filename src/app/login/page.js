"use client";

import { useState, useEffect, useMemo } from "react";
import Button from "@/shared/components/Button";
import Input from "@/shared/components/Input";
import ThemeToggle from "@/shared/components/ThemeToggle";
import { usePageVisible } from "@/shared/hooks/usePageVisible";

const LOCK_MAX_ATTEMPTS = 5; // mirrors loginLimiter MAX_FAILS_BEFORE_LOCK

// The session label (migration 016's `label` column): a name for THIS device, so
// a session can be told apart from its neighbours. It is not an identity — it
// gates nothing — and the route sanitises whatever we hand it, capping at the
// ledger's own 120 characters. Deliberately NOT persisted in the browser: a
// second store would need an effect-hydration dance (setState in an effect is a
// lint error here, and a lazy localStorage read mismatches SSR), and the ledger
// is already the record that outlives the tab.
const DEVICE_LABEL_MAX = 120;

function DeviceLabelField({ value, onChange }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="deviceLabel" className="flex justify-between text-sm font-medium">
        Device name <span className="text-xs text-text-muted font-normal">Optional</span>
      </label>
      <Input
        id="deviceLabel"
        icon="computer"
        placeholder="My laptop"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={DEVICE_LABEL_MAX}
        autoComplete="off"
      />
    </div>
  );
}

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState("");
  const [resetHint, setResetHint] = useState("");
  const [retryAfter, setRetryAfter] = useState(0);
  const [lockTotal, setLockTotal] = useState(0);
  const [attemptsLeft, setAttemptsLeft] = useState(LOCK_MAX_ATTEMPTS);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [hasPassword, setHasPassword] = useState(null);
  const [authMode, setAuthMode] = useState("password");
  const [ssoType, setSsoType] = useState("oidc");
  const [oidcConfigured, setOidcConfigured] = useState(false);
  const [oidcLoginLabel, setOidcLoginLabel] = useState("Sign in with OIDC");
  const [samlConfigured, setSamlConfigured] = useState(false);
  const [samlLoginLabel, setSamlLoginLabel] = useState("Sign in with SAML SSO");
  // Tag 3: true once /api/auth/status reports no password configured
  // anywhere (no stored hash, no INITIAL_PASSWORD env). The login page is
  // only reachable on a loopback console in that state — the card explains
  // entry is frictionless instead of advertising a default password.
  const [unconfigured, setUnconfigured] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("");
  // The second step (2FA). Set when the server answers a correct password with
  // {totpRequired:true}. The ticket is held for the code round-trip only; it is
  // single-use and expires in five minutes, so it lives in memory, never storage.
  const [totpStage, setTotpStage] = useState(false);
  const [totpTicket, setTotpTicket] = useState("");
  const [totpCode, setTotpCode] = useState("");

  // Footer status — version + gateway health, polled gently
  const [version, setVersion] = useState(null);
  const [gatewayOk, setGatewayOk] = useState(null);

  // Countdown for rate-limit lockout
  useEffect(() => {
    if (retryAfter <= 0) return;
    const id = setInterval(() => setRetryAfter((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [retryAfter]);

  useEffect(() => {
    async function checkAuth() {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

      try {
        const res = await fetch(`${baseUrl}/api/auth/status`, {
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          if (data.authenticated === true || data.requireLogin === false) {
            window.location.assign("/dashboard");
            return;
          }
          setHasPassword(!!data.hasPassword);
          setUnconfigured(!(data.hasPassword || data.hasInitialPassword));
          setAuthMode(data.authMode || "password");
          setSsoType(data.ssoType || "oidc");
          setOidcConfigured(data.oidcConfigured === true);
          setOidcLoginLabel(data.oidcLoginLabel || "Sign in with OIDC");
          setSamlConfigured(data.samlConfigured === true);
          setSamlLoginLabel(data.samlLoginLabel || "Sign in with SAML SSO");
        } else {
          // Safe fallback on non-OK response to avoid infinite loading state.
          setHasPassword(true);
        }
      } catch (err) {
        clearTimeout(timeoutId);
        setHasPassword(true);
      }
    }
    checkAuth();
  }, []);

  const visible = usePageVisible();

  // Footer telemetry — version once, health every 30s
  useEffect(() => {
    fetch("/api/version")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setVersion(d?.currentVersion || null))
      .catch(() => setVersion(null));
  }, []);

  useEffect(() => {
    if (!visible) return;
    const probeHealth = () =>
      fetch("/api/health")
        .then((r) => setGatewayOk(r.ok))
        .catch(() => setGatewayOk(false));
    probeHealth();
    const id = setInterval(probeHealth, 30000);
    return () => clearInterval(id);
  }, [visible]);

  // Tag 3: an unconfigured install is only reachable on the loopback console —
  // the server admits such logins with no credential (frictionless, today's
  // posture) and hands back the session cookie.
  const handleFrictionlessEntry = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: deviceLabel }),
      });
      if (res.ok) openGate();
      else {
        const data = await res.json();
        setError(data.error || "An error occurred. Please try again.");
      }
    } catch {
      setError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const openGate = () => {
    setSuccess(true);
    setTimeout(() => window.location.assign("/dashboard"), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 360);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResetHint("");

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, label: deviceLabel }),
      });

      const data = await res.json().catch(() => ({}));

      // A correct password on a 2FA-locked account is NOT yet a login: the
      // server answers 200 with a single-use ticket and NO cookie. Ask for the
      // code and resend the password alongside it (the password step is
      // re-verified; the code is checked against the ticket's user).
      if (res.ok && data.totpRequired) {
        setTotpTicket(data.totpTicket || "");
        setTotpStage(true);
        setError("");
        return;
      }

      if (res.ok) {
        openGate();
      } else {
        setError(data.error || "Invalid password");
        if (data.totpRequired) {
          // A wrong code keeps the ticket spendable for the next try? No — the
          // ticket is burned on use. Request a fresh one by letting the next
          // submit carry the stale ticket: the server mints a new one when the
          // code cannot be checked. Simplest honest path: clear it so the next
          // submit carries the password only and earns a new ticket.
          setTotpTicket("");
        }
        if (data.resetHint) setResetHint(data.resetHint);
        if (data.retryAfter) {
          const secs = Number(data.retryAfter);
          setRetryAfter(secs);
          setLockTotal(secs);
          setAttemptsLeft(0);
        } else if (typeof data.remainingBeforeLock === "number") {
          setAttemptsLeft(Math.max(0, data.remainingBeforeLock));
        }
      }
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleTotpSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResetHint("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The code alone is refused and a fresh ticket is minted; with a ticket
        // the code is what opens the gate. Password is resent because the step
        // is one handler: the door re-verifies it before it looks at the code.
        body: JSON.stringify({ password, label: deviceLabel, totpTicket, totpCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.totpRequired) {
        // A new ticket was minted (the previous one was spent or absent).
        setTotpTicket(data.totpTicket || "");
        setError("Enter the current code from your authenticator app.");
        return;
      }
      if (res.ok) {
        openGate();
        return;
      }
      setError(data.error || "Invalid authentication code");
      if (data.retryAfter) {
        const secs = Number(data.retryAfter);
        setRetryAfter(secs);
        setLockTotal(secs);
      } else if (typeof data.remainingBeforeLock === "number") {
        setAttemptsLeft(Math.max(0, data.remainingBeforeLock));
      }
    } catch {
      setError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleOidcLogin = () => {
    window.location.href = "/api/auth/oidc/start";
  };

  const handleSamlLogin = () => {
    window.location.href = "/api/auth/saml/start";
  };

  const trackCapsLock = (e) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  const isSsoEnabled = ["sso", "oidc", "saml", "both"].includes(authMode);
  const activeSsoType = ssoType || (authMode === "saml" ? "saml" : "oidc");

  const samlAvailable = isSsoEnabled && activeSsoType === "saml" && samlConfigured;
  const oidcAvailable = isSsoEnabled && activeSsoType === "oidc" && oidcConfigured;
  const ssoAvailable = samlAvailable || oidcAvailable;

  const passwordAvailable = authMode === "password" || authMode === "both" || !ssoAvailable;

  const attemptsSpent = useMemo(
    () => Array.from({ length: LOCK_MAX_ATTEMPTS }, (_, i) => i >= attemptsLeft),
    [attemptsLeft]
  );
  const hasFailed = attemptsLeft < LOCK_MAX_ATTEMPTS || retryAfter > 0;

  return (
    <main className="login-page" data-visible={visible}>
      <div className="login-landscape" aria-hidden="true">
        <div className="login-wings" />
        <div className="login-ripple" />
        <div className="login-spark" />
        <div className="login-brand"><span className="vela-mark" />Vela</div>
      </div>
      <section className="login-console" aria-label="Vela">
        <header className="flex items-center justify-between">
          <div className="login-footer-text flex items-center gap-2 text-xs" role="status">
            <span className={`login-status-dot ${gatewayOk === true ? "ok" : gatewayOk === false ? "bad" : ""}`} />
            {gatewayOk === true ? "Gateway online" : gatewayOk === false ? "Gateway unreachable" : "Checking gateway…"}
          </div>
          <ThemeToggle />
        </header>
        <div className="login-card">
          {hasPassword === null ? (
            <div className="login-crest flex items-center gap-3 text-text-muted" role="status">
              <span className="vela-mark" aria-hidden="true" />Checking access…
            </div>
          ) : unconfigured ? (
            <div className="login-stagger flex flex-col gap-4">
              <div>
                <h1>Welcome</h1>
                <p className="text-sm text-text-muted mt-2">
                  No dashboard password is set yet. Entry is open on this
                  machine. Set a password under Settings → Access to
                  enable remote access.
                </p>
              </div>
              {error && <p className="login-error-text text-xs">{error}</p>}
              <DeviceLabelField value={deviceLabel} onChange={setDeviceLabel} />
              <Button type="button" variant="primary" className="btn-login w-full" icon="login" loading={loading || success} onClick={handleFrictionlessEntry}>
                Enter dashboard
              </Button>
            </div>
          ) : (
            <div className="login-stagger flex flex-col gap-4">
              <div>
                <h1>
                  {samlAvailable
                    ? "Single sign-on"
                    : oidcAvailable
                    ? "Single sign-on"
                    : "Welcome back"}
                </h1>
                <p className="text-sm text-text-muted mt-2">
                  {samlAvailable
                    ? "Sign in with SAML 2.0 to enter the dashboard."
                    : oidcAvailable
                    ? "Sign in with your OIDC provider to enter the dashboard."
                    : "Sign in to your Vela dashboard."}
                </p>
              </div>

              {samlAvailable && (
                <Button type="button" variant="primary" className="btn-login w-full" icon="verified_user" onClick={handleSamlLogin}>
                  {samlLoginLabel}
                </Button>
              )}

              {oidcAvailable && (
                <Button type="button" variant="primary" className="btn-login w-full" icon="badge" onClick={handleOidcLogin}>
                  {oidcLoginLabel}
                </Button>
              )}

              {ssoAvailable && passwordAvailable && (
                <div className="login-footer-text flex items-center gap-3 text-2xs">
                  <div className="h-px flex-1 bg-border/60" />
                  or with password
                  <div className="h-px flex-1 bg-border/60" />
                </div>
              )}

              {passwordAvailable ? (
                <form onSubmit={totpStage ? handleTotpSubmit : handleLogin} className="flex flex-col gap-4">
                  {isSsoEnabled && !ssoAvailable && (
                    <p className="login-warn text-xs text-center">
                      {activeSsoType === "saml" ? "SAML SSO" : "OIDC"} login is enabled, but configuration is incomplete. Password login is still available for recovery.
                    </p>
                  )}

                  {totpStage && (
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-medium" htmlFor="totpCode">Authentication code</label>
                      <div className="relative">
                        <span className="login-glow" aria-hidden="true" />
                        <Input
                          id="totpCode"
                          type="text"
                          placeholder="6-digit code or a backup code"
                          value={totpCode}
                          onChange={(e) => setTotpCode(e.target.value)}
                          autoFocus
                          autoComplete="one-time-code"
                          maxLength={20}
                        />
                      </div>
                      <p className="text-xs text-text-muted">
                        Enter the code from your authenticator app, or one of your backup codes.
                      </p>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium" htmlFor="password">Password</label>
                      {hasFailed && retryAfter <= 0 && (
                        <span className="login-attempts" title={`${attemptsLeft} of ${LOCK_MAX_ATTEMPTS} attempts left before lockout`}>
                          {attemptsSpent.map((spent, i) => (
                            <i key={i} className={spent ? "spent" : ""} />
                          ))}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <span className="login-glow" aria-hidden="true" />
                      <Input
                        id="password"
                        icon="lock"
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyUp={trackCapsLock}
                        onKeyDown={trackCapsLock}
                        aria-invalid={!!error}
                        aria-describedby={error ? "login-error" : undefined}
                        required
                        autoFocus={!oidcAvailable && !totpStage}
                        autoComplete="current-password"
                        inputClassName="pr-11"
                      />
                      <button
                        type="button"
                        className="login-eye"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        title={showPassword ? "Hide password" : "Show password"}
                      >
                        <span className="material-symbols-outlined text-lg" aria-hidden="true">
                          {showPassword ? "visibility_off" : "visibility"}
                        </span>
                      </button>
                    </div>
                    {error && <p id="login-error" role="alert" className="login-error-text text-xs">{error}</p>}
                    {capsLockOn && (
                      <p className="login-warn text-xs flex items-center gap-1">
                        <span className="material-symbols-outlined text-sm" aria-hidden="true">keyboard_capslock</span>
                        Caps Lock is on
                      </p>
                    )}
                    {retryAfter > 0 && (
                      <div className="login-error flex flex-col gap-2 rounded-lg bg-red-500/10 border border-red-500/30 p-3">
                        <p className="login-error-text text-xs flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">lock_clock</span>
                          Locked. Retry in <span className="font-mono font-semibold">{retryAfter}s</span>.
                        </p>
                        {lockTotal > 0 && (
                          <div className="overflow-hidden rounded-full">
                            <div
                              key={lockTotal}
                              className="login-lockout-bar"
                              style={{ animationDuration: `${lockTotal}s` }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {resetHint && (
                      <p className="text-xs text-text-muted">
                        Forgot password? Open <code className="bg-sidebar px-1 rounded">Vela</code> CLI on the host → <b>Settings</b> → <b>Reset Password (clear)</b>, then set a new one from the local console.
                      </p>
                    )}
                  </div>

                  <DeviceLabelField value={deviceLabel} onChange={setDeviceLabel} />

                  <Button
                    type="submit"
                    variant="primary"
                    className="btn-login w-full"
                    iconRight={retryAfter > 0 ? "lock" : "arrow_forward"}
                    loading={loading}
                    disabled={retryAfter > 0 || success}
                  >
                    {retryAfter > 0 ? `Wait ${retryAfter}s` : totpStage ? "Verify code" : "Sign in"}
                  </Button>

                  {hasPassword === false && (
                      <p className="login-warn text-xs text-center flex items-center justify-center gap-1">
                        <span className="material-symbols-outlined text-sm" aria-hidden="true">warning</span>
                        Security risk: no password set. Remote access stays locked until one is set (Settings → Access).
                      </p>
                  )}
                </form>
              ) : (
                error && <p className="login-error-text text-xs">{error}</p>
              )}
            </div>
          )}
        </div>
        <footer className="login-footer-text flex justify-between text-xs">
          <span>Vela AI Gateway</span>
          {version && <span className="font-mono">v{version}</span>}
        </footer>
      </section>

      {/* Success flash — the gate opens */}
      {success && (
        <div className="login-success-flash" aria-hidden="true">
          <span className="ring" />
          <div className="relative flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[56px] text-brand-400" aria-hidden="true">verified</span>
            <p className="text-sm text-text-muted">Opening dashboard…</p>
          </div>
        </div>
      )}
    </main>
  );
}
