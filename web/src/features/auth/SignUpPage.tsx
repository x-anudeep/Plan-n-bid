import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  getCustomerInviteInfo,
  passwordProblem,
  sendEmailCode,
  signUpWithPassword,
  PASSWORD_MIN,
  type CustomerInviteInfo,
  type Role,
} from "../../lib/api";
import { useSession } from "../../app/session/useSession";
import { CodeStep } from "./CodeStep";
import { emailHint, errorText } from "./ui";
import "./auth.css";

type SignUpRole = Exclude<Role, "admin">;

// Customers sign up from their vendor's invite link (/customer-invite/:id → ?invite=…), so they aren't offered here.
const ROLES: { value: SignUpRole; label: string; blurb: string }[] = [
  {
    value: "vendor",
    label: "Vendor (dealer)",
    blurb: "I review projects and send proposals to clients.",
  },
  {
    value: "supplier",
    label: "Supplier",
    blurb: "I sell raw materials and bid on vendors’ requests.",
  },
];
const isRole = (v: string | null): v is SignUpRole =>
  v === "client" || v === "vendor" || v === "supplier";

/**
 * Sign-up (handoff SignUpSimple + CustSignUp): pick a role, name and email, then either a password (account created at once,
 * no email) or an emailed link / 6-digit code. New accounts wait for an admin's approval on /pending.
 */
export default function SignUpPage() {
  const [params] = useSearchParams();
  const fromUrl = params.get("role");
  const inviteId = params.get("invite");
  const [invite, setInvite] = useState<CustomerInviteInfo | null>(null);
  const [role, setRole] = useState<SignUpRole | "">(
    inviteId
      ? "client"
      : isRole(fromUrl) && fromUrl !== "client"
        ? fromUrl
        : "",
  );
  useEffect(() => {
    if (!inviteId) return;
    let live = true;
    getCustomerInviteInfo(inviteId).then(
      (i) => live && setInvite(i),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [inviteId]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"form" | "code">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { refresh } = useSession();
  const addr = email.trim().toLowerCase();
  const hint = emailHint(email);
  const pwProblem = password ? passwordProblem(password) : null;
  const ok =
    Boolean(role) &&
    name.trim().length > 1 &&
    addr.length > 0 &&
    !hint &&
    !pwProblem;

  const send = () =>
    sendEmailCode(addr, { role: role as SignUpRole, fullName: name.trim() });

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (password) {
        const { confirm } = await signUpWithPassword(addr, password, {
          role: role as SignUpRole,
          fullName: name.trim(),
        });
        if (confirm) setStep("code");
        else await refresh(); // signed in: the guards move them on to /pending
      } else {
        await send();
        setStep("code");
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (step === "code") {
    return (
      <CodeStep
        email={addr}
        resend={send}
        onVerified={() => refresh().then(() => undefined)}
        onChangeEmail={() => setStep("form")}
        lede={
          <>
            We emailed a link to <b>{addr}</b> to finish creating your account.
            Open it in this browser. If the email shows a 6-digit code instead,
            enter it below. If this email already has an account, you&apos;ll
            sign in to it with its existing role.
          </>
        }
      />
    );
  }

  return (
    <form className="au" onSubmit={start} aria-labelledby="su-title" noValidate>
      <div>
        <div className="kicker">Create an account</div>
        <h1
          id="su-title"
          className="disp"
          style={{ fontSize: 40, marginTop: 8 }}
        >
          {invite ? `${invite.org_name} invited you` : "Join Plan-n-Bid"}
        </h1>
        <p className="muted" style={{ marginTop: 10 }}>
          {inviteId
            ? "Create your customer account with the email the invite went to, then send your plans for a quotation. An admin approves new accounts first."
            : "An admin approves every new account before you can submit, propose or bid."}
        </p>
      </div>
      {!inviteId && fromUrl === "client" && (
        <p
          className="au-err"
          role="status"
          style={{ background: "transparent" }}
        >
          Customers join from their vendor’s invite link. Ask your vendor to
          invite you, then open the link in the email.
        </p>
      )}
      {!inviteId && (
        <fieldset>
          <legend>I am a…</legend>
          <div className="au-opts">
            {ROLES.map((r) => (
              <label
                key={r.value}
                className={`au-opt${role === r.value ? " on" : ""}`}
              >
                <input
                  type="radio"
                  name="role"
                  value={r.value}
                  checked={role === r.value}
                  onChange={() => setRole(r.value)}
                />
                <span>
                  <b>{r.label}</b>
                  <br />
                  <span className="muted small">{r.blurb}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>
            Want a quotation? Customers join from their vendor’s invite link.
          </p>
        </fieldset>
      )}
      <label className="au-field">
        Your name
        <input
          className="au-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          placeholder="Jane Smith"
        />
      </label>
      <label className="au-field">
        Email
        <input
          className={`au-input${hint ? " bad" : ""}`}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          placeholder="name@company.com"
          autoComplete="email"
          aria-invalid={Boolean(hint)}
        />
        {hint && <span className="au-hint">{hint}</span>}
      </label>
      <label className="au-field">
        Password{" "}
        <span className="muted small">
          (optional: at least {PASSWORD_MIN} characters)
        </span>
        <input
          className={`au-input${pwProblem ? " bad" : ""}`}
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
          autoComplete="new-password"
          aria-invalid={Boolean(pwProblem)}
        />
        <span
          className="au-hint"
          style={pwProblem ? undefined : { color: "var(--ink-2)" }}
        >
          {pwProblem ??
            "With a password you sign in right away, no email needed. Leave it empty to get an emailed link instead."}
        </span>
      </label>
      {error && (
        <div className="au-err" role="alert">
          {error}
        </div>
      )}
      <button
        type="submit"
        className="au-btn primary"
        aria-disabled={!ok || busy}
        disabled={busy}
      >
        {busy
          ? password
            ? "Creating…"
            : "Sending…"
          : password
            ? "Create account"
            : "Email me a sign-in link"}
      </button>
      <p className="muted small">
        Already have an account? <Link to="/signin">Sign in</Link>.
      </p>
    </form>
  );
}
